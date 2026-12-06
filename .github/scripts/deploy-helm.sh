#!/usr/bin/env bash
set -euo pipefail

# Deploys the NEOKART Helm chart to the currently configured kubectl context
# using a committed values-*.yaml.example base file plus runtime overrides
# generated from GitHub Environment secrets.

required_vars=(
  VALUES_FILE
  AWS_REGION
  IMAGE_TAG
  RDS_ENDPOINT
  REDIS_ENDPOINT
  RABBITMQ_ENDPOINT
  DB_PASSWORD
  MQ_PASSWORD
  JWT_SECRET
  MEDIA_S3_BUCKET
  MEDIA_CDN_URL
)

for var_name in "${required_vars[@]}"; do
  if [[ -z "${!var_name:-}" ]]; then
    echo "Error: required environment variable '$var_name' is not set." >&2
    exit 1
  fi
done

if [[ ! -f "$VALUES_FILE" ]]; then
  echo "Error: Helm values file '$VALUES_FILE' not found." >&2
  exit 1
fi

if [[ -z "${ECR_REGISTRY:-}" ]]; then
  AWS_ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
  ECR_REGISTRY="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"
fi
export ECR_REGISTRY

RUNTIME_VALUES_FILE="$(mktemp)"
chmod 600 "$RUNTIME_VALUES_FILE"
trap 'rm -f "$RUNTIME_VALUES_FILE"' EXIT

python3 - <<'PY' > "$RUNTIME_VALUES_FILE"
import json
import os
import urllib.parse

rds_endpoint = os.environ["RDS_ENDPOINT"].strip()
if ":" not in rds_endpoint:
    rds_endpoint = f"{rds_endpoint}:5432"

redis_endpoint = os.environ["REDIS_ENDPOINT"].strip()
if redis_endpoint.startswith("redis://"):
    redis_endpoint = redis_endpoint[len("redis://"):]
redis_host = redis_endpoint.split(":", 1)[0]

rabbitmq_endpoint = os.environ["RABBITMQ_ENDPOINT"].strip()
if rabbitmq_endpoint.startswith("amqps://"):
    rabbitmq_endpoint = rabbitmq_endpoint[len("amqps://"):]
if ":" not in rabbitmq_endpoint:
    rabbitmq_endpoint = f"{rabbitmq_endpoint}:5671"

db_pass = urllib.parse.quote(os.environ["DB_PASSWORD"], safe="")
mq_pass = urllib.parse.quote(os.environ["MQ_PASSWORD"], safe="")

overrides = {
    "image": {
        "registry": os.environ["ECR_REGISTRY"].strip(),
        "tag": os.environ["IMAGE_TAG"].strip(),
    },
    "config": {
        "mediaS3Bucket": os.environ["MEDIA_S3_BUCKET"].strip(),
        "mediaCdnUrl": os.environ["MEDIA_CDN_URL"].strip(),
    },
    "secrets": {
        "create": True,
        "existingSecret": "",
        "jwtSecret": os.environ["JWT_SECRET"],
        "authDatabaseUrl": f"postgres://neokart_admin:{db_pass}@{rds_endpoint}/auth_db?uselibpqcompat=true&sslmode=require",
        "catalogDatabaseUrl": f"postgres://neokart_admin:{db_pass}@{rds_endpoint}/catalog_db?uselibpqcompat=true&sslmode=require",
        "orderDatabaseUrl": f"postgres://neokart_admin:{db_pass}@{rds_endpoint}/order_db?uselibpqcompat=true&sslmode=require",
        "redisUrl": f"redis://{redis_host}:6379",
        "rabbitmqUrl": f"amqps://neokart_mq:{mq_pass}@{rabbitmq_endpoint}",
    },
}

print(json.dumps(overrides))
PY

helm upgrade --install neokart ./helm/neokart \
  -f "$VALUES_FILE" \
  -f "$RUNTIME_VALUES_FILE" \
  -n neokart \
  --create-namespace \
  --wait \
  --timeout 10m

kubectl get pods,ingress -n neokart
