import express from "express";
import pg from "pg";
import amqp from "amqplib";
import { randomUUID } from "node:crypto";

const { Pool } = pg;
const app = express();
const port = Number(process.env.PORT || 3003);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 15 });
pool.on("error", (error) => console.error("Unexpected order database pool error:", error.message));
const catalogUrl = process.env.CATALOG_SERVICE_URL || "http://localhost:3002";
const exchange = "neokart.orders";
const publisherQueue = "order.notifications";
let channel;
let connecting = false;

app.disable("x-powered-by");
app.use(express.json({ limit: "64kb" }));
app.get("/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ status: "ok", service: "order-service" }); }
  catch { res.status(503).json({ status: "unavailable" }); }
});

async function initialize() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id UUID PRIMARY KEY,
      customer_id TEXT NOT NULL,
      customer_email TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Order Placed',
      notification_status TEXT NOT NULL DEFAULT 'pending',
      address JSONB NOT NULL,
      payment_method TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      delivery_fee INTEGER NOT NULL,
      total INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS order_items (
      id BIGSERIAL PRIMARY KEY,
      order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL,
      name TEXT NOT NULL,
      image TEXT NOT NULL,
      unit_price INTEGER NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0)
    );
    CREATE TABLE IF NOT EXISTS order_outbox (
      id BIGSERIAL PRIMARY KEY,
      order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      payload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      published_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS orders_customer_created_idx ON orders (customer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS order_outbox_pending_idx ON order_outbox (id) WHERE published_at IS NULL;
  `);
}

async function publishPending() {
  if (!channel || !channel.connection || !channel.connection.stream.writable) return;
  const { rows } = await pool.query("SELECT id, payload FROM order_outbox WHERE published_at IS NULL ORDER BY id LIMIT 50");
  for (const event of rows) {
    const confirmed = await new Promise((resolve) => {
      channel.sendToQueue(publisherQueue, Buffer.from(JSON.stringify({ eventId: event.id, ...event.payload })), { persistent: true, contentType: "application/json" }, (error) => resolve(!error));
    });
    if (!confirmed) break;
    await pool.query("UPDATE order_outbox SET published_at=NOW() WHERE id=$1 AND published_at IS NULL", [event.id]);
  }
}

async function connectPublisher() {
  if (connecting || channel || !process.env.RABBITMQ_URL) return;
  connecting = true;
  try {
    const connection = await amqp.connect(process.env.RABBITMQ_URL);
    channel = await connection.createConfirmChannel();
    await channel.assertQueue(publisherQueue, { durable: true });
    connection.on("close", () => { channel = undefined; setTimeout(connectPublisher, 2000).unref(); });
    connection.on("error", (error) => console.error("RabbitMQ publisher error", error.message));
    publishPending().catch((error) => console.error("Outbox publish failed", error));
  } catch (error) {
    console.warn("RabbitMQ is not available; outbox will retry:", error.message);
    setTimeout(connectPublisher, 3000).unref();
  } finally { connecting = false; }
}

setInterval(() => publishPending().catch((error) => console.error("Outbox publish failed", error)), 2000).unref();
setInterval(connectPublisher, 3000).unref();

app.post("/", async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { items, address, paymentMethod, customerId, email = "" } = req.body;
    const methods = new Set(["UPI", "Card", "Cash on Delivery"]);
    if (!Array.isArray(items) || items.length < 1 || items.length > 50 || !methods.has(paymentMethod)) {
      return res.status(400).json({ error: "A non-empty cart and valid payment method are required" });
    }
    if (!address || !["name", "mobile", "street", "city", "state"].every((key) => typeof address[key] === "string" && address[key].trim()) ||
        !/^\d{6}$/.test(String(address.pincode || "")) || !/^\d{10}$/.test(String(address.mobile).replace(/\D/g, ""))) {
      return res.status(400).json({ error: "Enter a complete Indian delivery address and valid 10-digit mobile number" });
    }
    if (typeof customerId !== "string" || customerId.length < 6 || customerId.length > 128) {
      return res.status(400).json({ error: "A valid customer identifier is required" });
    }
    const quantities = new Map();
    for (const item of items) {
      if (typeof item.productId !== "string" || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) {
        return res.status(400).json({ error: "Each cart item needs a product ID and quantity between 1 and 20" });
      }
      quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
    }
    const lineItems = [];
    for (const [productId, quantity] of quantities) {
      const response = await fetch(`${catalogUrl}/${encodeURIComponent(productId)}`, { signal: AbortSignal.timeout(5000) });
      if (response.status === 404) return res.status(400).json({ error: `Product ${productId} is no longer available` });
      if (!response.ok) throw new Error("Catalog service could not validate the cart");
      const { product } = await response.json();
      if (quantity > product.stock) return res.status(409).json({ error: `${product.name} has only ${product.stock} left` });
      lineItems.push({ productId, name: product.name, image: product.image, unitPrice: Number(product.price), quantity });
    }
    const subtotal = lineItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const deliveryFee = subtotal >= 499 ? 0 : 49;
    const total = subtotal + deliveryFee;
    const orderId = randomUUID();
    const safeAddress = {
      name: address.name.trim().slice(0, 100),
      mobile: String(address.mobile).replace(/\D/g, ""),
      street: address.street.trim().slice(0, 250),
      city: address.city.trim().slice(0, 100),
      state: address.state.trim().slice(0, 100),
      pincode: String(address.pincode)
    };
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO orders (id, customer_id, customer_email, address, payment_method, subtotal, delivery_fee, total) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [orderId, customerId, String(email).slice(0, 254), safeAddress, paymentMethod, subtotal, deliveryFee, total]
    );
    for (const item of lineItems) {
      await client.query("INSERT INTO order_items (order_id, product_id, name, image, unit_price, quantity) VALUES ($1,$2,$3,$4,$5,$6)",
        [orderId, item.productId, item.name, item.image, item.unitPrice, item.quantity]);
    }
    const event = { orderId, customerId, email: String(email).slice(0, 254), total, createdAt: new Date().toISOString() };
    await client.query("INSERT INTO order_outbox (order_id,event_type,payload) VALUES ($1,'order.placed',$2)", [orderId, event]);
    await client.query("COMMIT");
    res.status(201).json({ order: { id: orderId, status: "Order Placed", notificationStatus: "pending", address: safeAddress, paymentMethod, items: lineItems, subtotal, deliveryFee, total, createdAt: event.createdAt } });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally { client.release(); }
});

app.get("/", async (req, res, next) => {
  try {
    const customerId = String(req.query.customerId || "");
    if (customerId.length < 6 || customerId.length > 128) return res.status(400).json({ error: "A valid customer identifier is required" });
    const { rows } = await pool.query(
      `SELECT o.id,o.status,o.notification_status,o.address,o.payment_method,o.subtotal,o.delivery_fee,o.total,o.created_at,
       COALESCE(json_agg(json_build_object('productId',i.product_id,'name',i.name,'image',i.image,'unitPrice',i.unit_price,'quantity',i.quantity))
       FILTER (WHERE i.id IS NOT NULL),'[]') AS items
       FROM orders o LEFT JOIN order_items i ON i.order_id=o.id
       WHERE o.customer_id=$1 GROUP BY o.id ORDER BY o.created_at DESC LIMIT 50`,
      [customerId]
    );
    res.json({ orders: rows.map((row) => ({ id: row.id, status: row.status, notificationStatus: row.notification_status, address: row.address, paymentMethod: row.payment_method, subtotal: row.subtotal, deliveryFee: row.delivery_fee, total: row.total, items: row.items, createdAt: row.created_at })) });
  } catch (error) { next(error); }
});

app.get("/:id", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.id,o.status,o.notification_status,o.address,o.payment_method,o.subtotal,o.delivery_fee,o.total,o.created_at,
       COALESCE(json_agg(json_build_object('productId',i.product_id,'name',i.name,'image',i.image,'unitPrice',i.unit_price,'quantity',i.quantity))
       FILTER (WHERE i.id IS NOT NULL),'[]') AS items
       FROM orders o LEFT JOIN order_items i ON i.order_id=o.id WHERE o.id=$1 GROUP BY o.id`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Order not found" });
    const row = rows[0];
    res.json({ order: { id: row.id, status: row.status, notificationStatus: row.notification_status, address: row.address, paymentMethod: row.payment_method, subtotal: row.subtotal, deliveryFee: row.delivery_fee, total: row.total, items: row.items, createdAt: row.created_at } });
  } catch (error) { next(error); }
});

app.use((error, _req, res, _next) => {
  console.error("Order request failed", error);
  res.status(500).json({ error: "Order service error" });
});

initialize().then(() => app.listen(port, "0.0.0.0", () => {
  console.log(`Order service listening on ${port}`);
  connectPublisher();
})).catch((error) => { console.error("Order service failed to initialize", error); process.exit(1); });
