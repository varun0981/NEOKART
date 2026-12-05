import express from "express";
import pg from "pg";
import { createClient } from "redis";
import { seedProducts } from "./products.js";

const { Pool } = pg;
const app = express();
const port = Number(process.env.PORT || 3002);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 15 });
pool.on("error", (error) => console.error("Unexpected catalog database pool error:", error.message));
const cache = createClient({ url: process.env.REDIS_URL });
cache.on("error", (error) => console.warn("Redis cache unavailable:", error.message));
cache.connect().catch((error) => console.warn("Redis cache unavailable:", error.message));

app.disable("x-powered-by");
app.get("/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ status: "ok", service: "catalog-service" }); }
  catch { res.status(503).json({ status: "unavailable" }); }
});
app.get("/categories", async (_req, res, next) => {
  try {
    const { rows } = await pool.query("SELECT DISTINCT category FROM products ORDER BY category");
    res.json({ categories: rows.map((row) => row.category) });
  } catch (error) { next(error); }
});

async function initialize() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0),
      mrp INTEGER NOT NULL CHECK (mrp >= price),
      rating NUMERIC(2,1) NOT NULL DEFAULT 0,
      reviews INTEGER NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0,
      express BOOLEAN NOT NULL DEFAULT FALSE,
      image TEXT NOT NULL,
      tag TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      specs JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS products_category_idx ON products (category);
    CREATE INDEX IF NOT EXISTS products_name_idx ON products USING GIN (to_tsvector('simple', name || ' ' || category));
  `);
  const sql = `INSERT INTO products
    (id,name,category,price,mrp,rating,reviews,stock,express,image,tag,description,specs)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
    ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, category=EXCLUDED.category, price=EXCLUDED.price,
    mrp=EXCLUDED.mrp, rating=EXCLUDED.rating, reviews=EXCLUDED.reviews, stock=EXCLUDED.stock,
    express=EXCLUDED.express, image=EXCLUDED.image, tag=EXCLUDED.tag, description=EXCLUDED.description,
    specs=EXCLUDED.specs, updated_at=NOW()`;
  for (const product of seedProducts) {
    await pool.query(sql, [product.id, product.name, product.category, product.price, product.mrp, product.rating,
      product.reviews, product.stock, product.express, product.image, product.tag, product.description, JSON.stringify(product.specs)]);
  }
}

app.get("/", async (req, res, next) => {
  try {
    const category = String(req.query.category || "").trim();
    const search = String(req.query.q || "").trim();
    const key = `products:${category}:${search.toLowerCase()}`;
    if (cache.isReady) {
      const cached = await cache.get(key);
      if (cached) return res.json(JSON.parse(cached));
    }
    const params = [];
    const clauses = [];
    if (category && category !== "All") { params.push(category); clauses.push(`category = $${params.length}`); }
    if (search) {
      params.push(`%${search}%`);
      clauses.push(`(name ILIKE $${params.length} OR category ILIKE $${params.length} OR description ILIKE $${params.length})`);
    }
    const { rows } = await pool.query(`SELECT id,name,category,price,mrp,rating,reviews,stock,express,image,tag,description,specs FROM products ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""} ORDER BY id`, params);
    const payload = { products: rows };
    if (cache.isReady) await cache.set(key, JSON.stringify(payload), { EX: 60 }).catch(() => {});
    res.json(payload);
  } catch (error) { next(error); }
});

app.get("/:id", async (req, res, next) => {
  try {
    const { rows } = await pool.query("SELECT id,name,category,price,mrp,rating,reviews,stock,express,image,tag,description,specs FROM products WHERE id=$1", [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: "Product not found" });
    res.json({ product: rows[0] });
  } catch (error) { next(error); }
});

app.use((error, _req, res, _next) => {
  console.error("Catalog request failed", error);
  res.status(500).json({ error: "Catalog service error" });
});

initialize().then(() => app.listen(port, "0.0.0.0", () => console.log(`Catalog service listening on ${port}`)))
  .catch((error) => { console.error("Catalog service failed to initialize", error); process.exit(1); });
