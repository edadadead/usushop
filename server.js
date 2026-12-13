const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = process.env.PORT || 10000;
const ADMIN_KEY = process.env.ADMIN_KEY;

// Temporary shared storage: cleared whenever this server restarts.
const orders = [];

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", chunk => {
      body += chunk;
      if (body.length > 20000) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });

    req.on("end", () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });

    req.on("error", reject);
  });
}

function hasValidAdminKey(supplied) {
  if (!ADMIN_KEY || !supplied) return false;

  const expected = Buffer.from(ADMIN_KEY);
  const actual = Buffer.from(supplied);

  return expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  try {
    if (req.method === "POST" && url.pathname === "/api/orders") {
      const data = await readJson(req);

      const name = String(data.name || "").trim();
      const location = String(data.location || "").trim();
      const total = Number(data.total);

      if (
        !name || name.length > 80 ||
        !location || location.length > 160 ||
        !Array.isArray(data.items) || data.items.length < 1 ||
        !Number.isInteger(total) || total < 1
      ) {
        return sendJson(res, 400, { error: "Invalid order details." });
      }

      const order = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        name,
        location,
        items: data.items.map(item => ({
          name: String(item.name || "").slice(0, 80),
          quantity: Math.max(1, Math.min(99, Number(item.quantity) || 1)),
          price: Math.max(0, Number(item.price) || 0)
        })),
        total,
        payment: "Cash on delivery"
      };

      orders.push(order);
      return sendJson(res, 201, { ok: true });
    }

    if (req.method === "GET" && url.pathname === "/api/orders") {
      if (!hasValidAdminKey(req.headers["x-admin-key"])) {
        return sendJson(res, 401, { error: "Unauthorized" });
      }

      return sendJson(res, 200, orders.slice().reverse());
    }

    if (req.method === "GET" && url.pathname === "/") {
      const indexPath = path.join(__dirname, "index.html");

      if (!fs.existsSync(indexPath)) {
        res.writeHead(404);
        return res.end("index.html not found");
      }

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(fs.readFileSync(indexPath));
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  } catch (error) {
    console.error(error);
    if (!res.headersSent) sendJson(res, 500, { error: "Server error." });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Usushop listening on port ${PORT}`);
});
