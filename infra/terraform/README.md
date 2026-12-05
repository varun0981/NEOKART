# NEOKART AWS Infrastructure (Terraform)

Provisions the complete AWS environment for **NEOKART** in `ap-south-1` (Mumbai) with multi-workspace support (`dev`, `stage`, `prod`):

- **VPC (`vpc.tf`)**: `10.0.0.0/16` across `ap-south-1a` & `ap-south-1b` with public subnets, `/20` private subnets for EKS Pods, isolated database subnets, single NAT Gateway, and EKS ELB discovery tags.
- **ECR (`ecr.tf`)**: 6 private repositories (`neokart-frontend`, `neokart-api-gateway`, `neokart-auth-service`, `neokart-catalog-service`, `neokart-order-service`, `neokart-notification-worker`) with scan-on-push, `force_delete = true`, and lifecycle policy retaining the last 10 images.
- **EKS (`eks.tf`, `addons.tf`)**: Kubernetes `1.35` with API access entries, `AL2023_x86_64_STANDARD` managed node group, EKS managed add-ons (`coredns`, `kube-proxy`, `vpc-cni`, `aws-ebs-csi-driver`, `eks-pod-identity-agent`), `aws-load-balancer-controller` via Pod Identity, and `metrics-server` for HPA.
- **Managed Data & Messaging (`data-services.tf`)**: Private Amazon RDS PostgreSQL 17, Amazon ElastiCache Redis 7, Amazon MQ RabbitMQ, and AWS Secrets Manager (`<prefix>/runtime-secrets`).
- **CI/CD & Helm Integration (`github-oidc.tf`, `outputs.tf`)**: GitHub Actions OIDC role (`repo:varun0981/NEOKART:*`) and automatic generation of `helm/neokart/values-prod.yaml`.

## Prerequisites

- Terraform `>= 1.10`
- AWS CLI v2 configured (`aws login` or SSO/credentials with admin/provisioning permissions in `ap-south-1`)
- `kubectl` and `helm` (`>= 3.x`)
- Docker (for building and pushing service images)

## 1. Initialize & Select Workspace

```sh
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars
# Edit terraform.tfvars and set strong db_password and mq_password values

terraform init
terraform workspace new prod   # or dev / stage
```

> **Optional Remote State**: After creating an S3 bucket named `neokart-terraform-state` in `ap-south-1`, uncomment the `backend "s3"` block in `versions.tf` and run `terraform init -migrate-state`.

## 2. Provision AWS Infrastructure

```sh
terraform plan
terraform apply
```

When `terraform apply` finishes, it prints all endpoints and automatically writes the live ECR registry, RDS, ElastiCache, and Amazon MQ connection strings into `../../helm/neokart/values-prod.yaml`.

> **Security note**: `helm/neokart/values-prod.yaml` contains generated database/broker credentials after `terraform apply`. Do not commit live credentials to Git; for long-lived production deployments, sync from AWS Secrets Manager using External Secrets Operator and set `secrets.create = false` with `secrets.existingSecret`.

## 3. Initialize RDS Databases

Because RDS is private (`publicly_accessible = false`), create the three service databases (`auth_db`, `catalog_db`, `order_db`) from inside the EKS cluster using a temporary PostgreSQL client pod:

```sh
aws eks update-kubeconfig --region ap-south-1 --name "$(terraform output -raw eks_cluster_name)"

kubectl run pg-init --rm -i --tty --restart=Never \
  --image=postgres:17-alpine -n default -- \
  psql "postgres://neokart_admin:<DB_PASSWORD>@$(terraform output -raw rds_endpoint)/neokart?sslmode=require" \
  -c "CREATE DATABASE auth_db;" \
  -c "CREATE DATABASE catalog_db;" \
  -c "CREATE DATABASE order_db;"
```

## 4. Build & Push Images to Amazon ECR

```sh
ECR_REGISTRY="$(terraform output -raw ecr_registry_url)"
aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin "$ECR_REGISTRY"

# From the repository root:
cd ../..
IMAGE_TAG="1.0.0"

docker build --platform linux/amd64 --build-arg VITE_API_URL=/api -t "$ECR_REGISTRY/neokart-frontend:$IMAGE_TAG" ./frontend
docker build --platform linux/amd64 -t "$ECR_REGISTRY/neokart-api-gateway:$IMAGE_TAG" ./api-gateway
docker build --platform linux/amd64 -t "$ECR_REGISTRY/neokart-auth-service:$IMAGE_TAG" ./services/auth-service
docker build --platform linux/amd64 -t "$ECR_REGISTRY/neokart-catalog-service:$IMAGE_TAG" ./services/catalog-service
docker build --platform linux/amd64 -t "$ECR_REGISTRY/neokart-order-service:$IMAGE_TAG" ./services/order-service
docker build --platform linux/amd64 -t "$ECR_REGISTRY/neokart-notification-worker:$IMAGE_TAG" ./services/notification-worker

for repo in neokart-frontend neokart-api-gateway neokart-auth-service neokart-catalog-service neokart-order-service neokart-notification-worker; do
  docker push "$ECR_REGISTRY/$repo:$IMAGE_TAG"
done
```

## 5. Deploy NEOKART via Helm

```sh
helm upgrade --install neokart ./helm/neokart \
  --namespace neokart \
  --create-namespace \
  -f ./helm/neokart/values-prod.yaml \
  --set-string image.tag="1.0.0" \
  --atomic \
  --timeout 5m

kubectl get pods,svc,ingress,hpa -n neokart
```

## 6. Clean Teardown

Uninstall the Helm release first so the AWS Load Balancer Controller deletes the provisioned ALB and target groups before Terraform destroys the VPC:

```sh
helm uninstall neokart -n neokart || true
kubectl delete namespace neokart --ignore-not-found

cd infra/terraform
terraform destroy
```
