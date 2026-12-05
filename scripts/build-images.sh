#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

build_image() {
  local image="$1"
  local context="$2"
  docker build \
    --file "$ROOT_DIR/$context/Dockerfile" \
    --tag "$image" \
    "$ROOT_DIR/$context"
}

build_image neokart-frontend:latest frontend
build_image neokart-api-gateway:latest api-gateway
build_image neokart-auth-service:latest services/auth-service
build_image neokart-catalog-service:latest services/catalog-service
build_image neokart-order-service:latest services/order-service
build_image neokart-notification-worker:latest services/notification-worker
