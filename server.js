const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = process.env.PORT || 10000;
const ADMIN_KEY = process.env.ADMIN_KEY;
const orders = []; // In-memory only; clears when the server restarts.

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
    if (req.method === "GET" && url.pathname === "/") {
      const indexPath = path.join(__dirname, "index.html");

      if (!fs.existsSync(indexPath)) {
        res.writeHead(404);
        return res.end("index.html not found");
      }

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(fs.readFileSync(indexPath));
    }

    if (req.method === "POST" && url.pathname === "/api/orders") {
      const data = await readJson(req);
      const name = String(data.name || "").trim();
      const location = String(data.location || "").trim();
      const total = Number(data.total);

      if (
        !name || name.length > 80 ||
        !location || location.length > 160 ||
        !Array.isArray(data.items) ||
        data.items.length < 1 ||
        data.items.length > 20 ||
        !Number.isInteger(total) ||
        total < 1
      ) {
        return sendJson(res, 400, { error: "Invalid order details." });
      }

      const items = data.items.map(item => ({
        name: String(item.name || "").slice(0, 80),
        quantity: Math.max(1, Math.min(99, Number(item.quantity) || 1)),
        price: Math.max(0, Math.min(100000, Number(item.price) || 0))
      }));

      const order = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        name,
        location,
        items,
        total,
        payment: "Cash on delivery",
        status: "coming",
        etaAt: null
      };

      orders.push(order);
      return sendJson(res, 201, { ok: true, order });
    }

    if (req.method === "GET" && url.pathname === "/api/orders") {
      if (!hasValidAdminKey(req.headers["x-admin-key"])) {
        return sendJson(res, 401, { error: "Unauthorized" });
      }

      return sendJson(res, 200, orders.slice().reverse());
    }

    if (req.method === "GET" && url.pathname.startsWith("/api/orders/")) {
      const id = decodeURIComponent(
        url.pathname.slice("/api/orders/".length)
      );
      const order = orders.find(item => item.id === id);

      if (!order) {
        return sendJson(res, 404, { error: "Order not found." });
      }

      return sendJson(res, 200, {
        id: order.id,
        name: order.name,
        location: order.location,
        items: order.items,
        total: order.total,
        status: order.status,
        etaAt: order.etaAt
      });
    }

    if (req.method === "PATCH" && url.pathname.startsWith("/api/orders/")) {
      if (!hasValidAdminKey(req.headers["x-admin-key"])) {
        return sendJson(res, 401, { error: "Unauthorized" });
      }

      const id = decodeURIComponent(
        url.pathname.slice("/api/orders/".length)
      );
      const order = orders.find(item => item.id === id);

      if (!order) {
        return sendJson(res, 404, { error: "Order not found." });
      }

      const data = await readJson(req);
      const allowedStatuses = [
        "coming",
        "repairing",
        "repairing others",
        "delayed",
        "finished"
      ];

      if (!allowedStatuses.includes(data.status)) {
        return sendJson(res, 400, { error: "Invalid status." });
      }

      const etaMinutes = data.etaMinutes;

      if (
        etaMinutes !== null &&
        (!Number.isInteger(etaMinutes) || etaMinutes < 1 || etaMinutes > 240)
      ) {
        return sendJson(res, 400, {
          error: "ETA must be 1–240 minutes or blank."
        });
      }

      order.status = data.status;
      order.etaAt =
        data.status === "finished" || etaMinutes === null
          ? null
          : Date.now() + etaMinutes * 60 * 1000;

      return sendJson(res, 200, { ok: true, order });
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  } catch (error) {
    console.error(error);
    if (!res.headersSent) {
      sendJson(res, 500, { error: "Server error." });
    }
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Usushop listening on port ${PORT}`);
});
