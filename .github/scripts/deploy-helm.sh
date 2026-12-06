#!/usr/bin/env bash
set -euo pipefail

# Deploys the NEOKART Helm chart to the currently configured kubectl context.
# When GitHub Environment secrets are populated, injects them over values-*.yaml.example.
# If environment secrets are not yet set and the Helm release already exists in the cluster,
# performs an in-place image upgrade with --reuse-values so existing cluster secrets stay intact.

core_vars=(
  VALUES_FILE
  AWS_REGION
  IMAGE_TAG
  CLUSTER_NAME
  ENV_NAME
  APP_HOST
)

for var_name in "${core_vars[@]}"; do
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

secret_vars=(
  RDS_ENDPOINT
  REDIS_ENDPOINT
  RABBITMQ_ENDPOINT
  DB_PASSWORD
  MQ_PASSWORD
  JWT_SECRET
  MEDIA_S3_BUCKET
  MEDIA_CDN_URL
)

missing_secrets=()
for var_name in "${secret_vars[@]}"; do
  if [[ -z "${!var_name:-}" ]]; then
    missing_secrets+=("$var_name")
  fi
done

if [[ ${#missing_secrets[@]} -eq 0 ]]; then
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
elif helm status neokart -n neokart >/dev/null 2>&1; then
  echo "Notice: GitHub Environment secrets not set (${missing_secrets[*]}). Upgrading existing release with --reuse-values."
  helm upgrade neokart ./helm/neokart \
    -n neokart \
    --reuse-values \
    --set-string "image.registry=${ECR_REGISTRY}" \
    --set-string "image.tag=${IMAGE_TAG}" \
    --wait \
    --timeout 10m
else
  echo "Error: missing GitHub Environment secrets (${missing_secrets[*]}) and no existing 'neokart' release found in cluster '${CLUSTER_NAME}'." >&2
  exit 1
fi

SERVICES=(
  frontend
  api-gateway
  auth-service
  catalog-service
  order-service
  notification-worker
)

for svc in "${SERVICES[@]}"; do
  kubectl rollout status "deployment/${svc}" -n neokart --timeout=5m
done

ALB_HOSTNAME="$(kubectl get ingress neokart -n neokart -o jsonpath='{.status.loadBalancer.ingress[0].hostname}' 2>/dev/null || true)"
HELM_REVISION="$(helm status neokart -n neokart -o json | python3 -c 'import sys, json; print(json.load(sys.stdin).get("version", "unknown"))')"

LIVE_URL="https://${APP_HOST}"
HTTP_CODE="N/A"
HEALTH_STATUS="Pending"
if HTTP_CODE="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "${LIVE_URL}/health" 2>/dev/null)"; then
  HEALTH_STATUS="HTTP ${HTTP_CODE} via ${LIVE_URL}/health"
elif [[ -n "$ALB_HOSTNAME" ]]; then
  if ALB_CODE="$(curl -sSk -o /dev/null -w '%{http_code}' --max-time 15 -H "Host: ${APP_HOST}" "https://${ALB_HOSTNAME}/health" 2>/dev/null)"; then
    HTTP_CODE="${ALB_CODE} (ALB)"
    HEALTH_STATUS="HTTP ${ALB_CODE} via ALB (${ALB_HOSTNAME}; DNS ${APP_HOST} not yet resolving)"
  else
    HEALTH_STATUS="DNS ${APP_HOST} not yet resolving; ALB ${ALB_HOSTNAME} provisioned"
  fi
fi

echo "Deployment verified: cluster=${CLUSTER_NAME}, revision=${HELM_REVISION}, health=${HEALTH_STATUS}"
kubectl get pods,ingress -n neokart

if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  {
    echo "## NEOKART Kubernetes Deployment Summary (\`${ENV_NAME}\`)"
    echo ""
    echo "| Field | Value |"
    echo "| --- | --- |"
    echo "| **Target EKS Cluster** | \`${CLUSTER_NAME}\` (\`${AWS_REGION}\`) |"
    echo "| **Helm Release / Revision** | \`neokart\` (namespace \`neokart\`, revision \`${HELM_REVISION}\`) |"
    echo "| **Live HTTPS Endpoint** | ${LIVE_URL} |"
    echo "| **Live HTTPS Status Code** | \`${HTTP_CODE}\` (${HEALTH_STATUS}) |"
    echo "| **Ingress ALB Hostname** | \`${ALB_HOSTNAME:-pending}\` |"
    echo ""
    echo "### Microservice Image Tags"
    echo ""
    echo "| Microservice | Image |"
    echo "| --- | --- |"
    for svc in "${SERVICES[@]}"; do
      echo "| \`${svc}\` | \`${ECR_REGISTRY}/neokart-${svc}:${IMAGE_TAG}\` |"
    done
    echo ""
    echo "### Pod Status (\`kubectl get pods -n neokart -o wide\`)"
    echo ""
    echo "| Pod | Ready | Status | Restarts | Age | Pod IP | Node |"
    echo "| --- | --- | --- | --- | --- | --- | --- |"
    PODS_JSON_FILE="$(mktemp)"
    kubectl get pods -n neokart -o json > "$PODS_JSON_FILE"
    python3 - "$PODS_JSON_FILE" <<'PY'
import json
import sys
from datetime import datetime, timezone

with open(sys.argv[1], encoding="utf-8") as fh:
    data = json.load(fh)
now = datetime.now(timezone.utc)

def fmt_age(ts):
    if not ts:
        return "-"
    dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    secs = max(0, int((now - dt).total_seconds()))
    if secs < 60:
        return f"{secs}s"
    if secs < 3600:
        return f"{secs // 60}m"
    if secs < 86400:
        return f"{secs // 3600}h"
    return f"{secs // 86400}d"

for pod in data.get("items", []):
    name = pod["metadata"]["name"]
    statuses = pod.get("status", {}).get("containerStatuses", [])
    ready = f"{sum(1 for c in statuses if c.get('ready'))}/{len(statuses)}"
    restarts = sum(c.get("restartCount", 0) for c in statuses)
    phase = pod.get("status", {}).get("phase", "Unknown")
    age = fmt_age(pod["metadata"].get("creationTimestamp"))
    pod_ip = pod.get("status", {}).get("podIP", "-")
    node = pod.get("spec", {}).get("nodeName", "-")
    print(f"| `{name}` | `{ready}` | `{phase}` | `{restarts}` | `{age}` | `{pod_ip}` | `{node}` |")
PY
    rm -f "$PODS_JSON_FILE"
  } >> "$GITHUB_STEP_SUMMARY"
fi
