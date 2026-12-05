# NEOKART

NEOKART is a dark, neon-accented Indian marketplace demo with a React storefront and independently deployable Node.js services.

## Run locally

Requirements: Docker Compose v2, or Node.js 24+ for frontend-only development.

```sh
cp .env.example .env
docker compose up --build
```

Open the storefront at [http://localhost:8080](http://localhost:8080). The API gateway is on port `8000`; RabbitMQ management is on `15672` (`neokart` and the local password from `.env`). PostgreSQL, Redis and RabbitMQ data persist in named Docker volumes. Seed products are inserted automatically by the catalog service on startup.

For frontend-only work, install dependencies from the workspace root with `npm install`, then run `npm run dev`. The Vite app uses the seeded preview catalog when the API is offline.

## Services

| Component | Port | Responsibility |
| --- | ---: | --- |
| Frontend | 8080 (Vite: 5173) | Storefront, account UI, cart, checkout and order tracker |
| API gateway | 8000 | Rate-limited reverse proxy and security headers |
| Auth service | 3001 | Accounts, JWTs and saved Indian addresses (`auth_db`) |
| Catalog service | 3002 | Seeded products, categories, search and Redis cache (`catalog_db`) |
| Order service | 3003 | Server-priced checkout, order history and transactional outbox (`order_db`) |
| Notification worker | — | Consumes order confirmations and records delivery status |

The order service obtains authoritative prices from the catalog before checkout and writes an outbox event in the same PostgreSQL transaction as the order. The worker is an example confirmation consumer; connect an approved email/SMS provider before sending customer notifications.

## EKS / Helm

`infra/helm/neokart` deploys the stateless workloads and an ingress. Build and push the service images using the repository Dockerfiles, then set the image repositories/tags in `values.yaml` or with Helm overrides. Point the services at managed PostgreSQL databases, ElastiCache Redis, and Amazon MQ/RabbitMQ; do not install stateful data services from this chart.

Create the Kubernetes Secret named by `runtimeSecret` (default `neokart-runtime`) using AWS Secrets Manager / External Secrets Operator or your approved secret workflow. Required keys are `jwtSecret`, `authDatabaseUrl`, `catalogDatabaseUrl`, `orderDatabaseUrl`, `redisUrl`, and `rabbitmqUrl`. Configure the frontend image with `VITE_API_URL=/api` at build time so the ingress can route `/api` to the gateway and `/` to the frontend.

```sh
helm upgrade --install neokart infra/helm/neokart \
  --namespace neokart --create-namespace \
  --set ingress.host=shop.example.in
```

Before production, provide TLS at ingress, set a restrictive `CORS_ORIGIN`, use strong managed secrets and private database networking, enable backups/monitoring, and connect real payment and notification providers. The included payment choices are checkout selections only; this project does not collect card data or initiate payments.

## API routes

- `GET /api/products?q=&category=` and `GET /api/products/:id`
- `GET /api/categories`
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `GET|POST /api/auth/addresses`
- `POST /api/orders`, `GET /api/orders?customerId=...`, `GET /api/orders/:id`
