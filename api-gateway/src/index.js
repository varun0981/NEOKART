import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createProxyMiddleware } from "http-proxy-middleware";

const app = express();
const port = Number(process.env.PORT || 8000);
const services = {
  auth: process.env.AUTH_SERVICE_URL || "http://localhost:3001",
  catalog: process.env.CATALOG_SERVICE_URL || "http://localhost:3002",
  orders: process.env.ORDER_SERVICE_URL || "http://localhost:3003"
};

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(",") || ["http://localhost:8080", "http://localhost:5173"] }));
app.use(rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: "draft-7", legacyHeaders: false }));
app.get("/health", (_req, res) => res.json({ status: "ok", service: "api-gateway" }));

for (const [prefix, target, upstreamPrefix = ""] of [
  ["/api/auth", services.auth],
  ["/api/products", services.catalog],
  ["/api/categories", services.catalog, "/categories"],
  ["/api/orders", services.orders]
]) {
  app.use(prefix, createProxyMiddleware({
    target,
    changeOrigin: true,
    pathRewrite: (_path, req) => req.originalUrl.replace(prefix, upstreamPrefix) || "/",
    proxyTimeout: 10_000,
    timeout: 12_000,
    on: {
      error: (_error, _req, res) => {
        if (!res.headersSent) res.status(502).json({ error: "Upstream service unavailable" });
      }
    }
  }));
}

app.use((_req, res) => res.status(404).json({ error: "Route not found" }));
app.listen(port, "0.0.0.0", () => console.log(`NEOKART API gateway listening on ${port}`));
