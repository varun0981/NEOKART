import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pg from "pg";

const { Pool } = pg;
const app = express();
const port = Number(process.env.PORT || 3001);
const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) throw new Error("JWT_SECRET is required");
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
pool.on("error", (error) => console.error("Unexpected auth database pool error:", error.message));

app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.get("/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ status: "ok", service: "auth-service" }); }
  catch { res.status(503).json({ status: "unavailable" }); }
});

async function initialize() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS addresses (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      street TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      pincode CHAR(6) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

function issueToken(user) {
  return jwt.sign({ sub: user.id, email: user.email, name: user.name }, jwtSecret, { expiresIn: "12h", issuer: "neokart" });
}

function requireAuth(req, res, next) {
  const token = req.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try {
    const claims = jwt.verify(token, jwtSecret, { issuer: "neokart" });
    req.userId = claims.sub;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

app.post("/register", async (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (name.length < 2 || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 10 || password.length > 128) {
      return res.status(400).json({ error: "Provide a valid name, email, and password (10–128 characters)" });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const { rows } = await pool.query(
      "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email",
      [name, email, passwordHash]
    );
    res.status(201).json({ user: rows[0], token: issueToken(rows[0]) });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "An account with this email already exists" });
    next(error);
  }
});

app.post("/login", async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const { rows } = await pool.query("SELECT id, name, email, password_hash FROM users WHERE email = $1", [email]);
    if (!rows[0] || !(await bcrypt.compare(String(req.body.password || ""), rows[0].password_hash))) {
      return res.status(401).json({ error: "Email or password is incorrect" });
    }
    const { password_hash: _passwordHash, ...user } = rows[0];
    res.json({ user, token: issueToken(user) });
  } catch (error) { next(error); }
});

app.get("/me", requireAuth, async (req, res, next) => {
  try {
    const { rows } = await pool.query("SELECT id, name, email FROM users WHERE id = $1", [req.userId]);
    if (!rows[0]) return res.status(404).json({ error: "Account not found" });
    res.json({ user: rows[0] });
  } catch (error) { next(error); }
});

app.get("/addresses", requireAuth, async (req, res, next) => {
  try {
    const { rows } = await pool.query("SELECT id, full_name AS name, mobile, street, city, state, pincode FROM addresses WHERE user_id = $1 ORDER BY created_at DESC", [req.userId]);
    res.json({ addresses: rows });
  } catch (error) { next(error); }
});

app.post("/addresses", requireAuth, async (req, res, next) => {
  try {
    const { name, mobile, street, city, state, pincode } = req.body;
    if (![name, mobile, street, city, state].every((v) => typeof v === "string" && v.trim()) || !/^\d{6}$/.test(String(pincode || "")) || !/^\d{10}$/.test(String(mobile || "").replace(/\D/g, ""))) {
      return res.status(400).json({ error: "Enter a complete Indian delivery address and valid 10-digit mobile number" });
    }
    const { rows } = await pool.query(
      "INSERT INTO addresses (user_id, full_name, mobile, street, city, state, pincode) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, full_name AS name, mobile, street, city, state, pincode",
      [req.userId, name.trim(), mobile.replace(/\D/g, ""), street.trim(), city.trim(), state.trim(), pincode]
    );
    res.status(201).json({ address: rows[0] });
  } catch (error) { next(error); }
});

app.use((error, _req, res, _next) => {
  console.error("Auth service request failed", error);
  res.status(500).json({ error: "Authentication service error" });
});

initialize().then(() => app.listen(port, "0.0.0.0", () => console.log(`Auth service listening on ${port}`)))
  .catch((error) => { console.error("Auth service failed to initialize", error); process.exit(1); });
