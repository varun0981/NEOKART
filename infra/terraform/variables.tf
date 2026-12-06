variable "aws_region" {
  description = "AWS region where NEOKART infrastructure is provisioned."
  type        = string
  default     = "ap-south-1"
}

variable "project_name" {
  description = "Project prefix for all AWS resources."
  type        = string
  default     = "neokart"
}

variable "eks_cluster_version" {
  description = "Amazon EKS Kubernetes version."
  type        = string
  default     = "1.35"
}

variable "vpc_cidr" {
  description = "CIDR block for the NEOKART VPC."
  type        = string
  default     = "10.0.0.0/16"
}

variable "availability_zones" {
  description = "Availability Zones in ap-south-1 for high-availability subnets."
  type        = list(string)
  default     = ["ap-south-1a", "ap-south-1b"]
}

variable "db_username" {
  description = "Master username for the Amazon RDS PostgreSQL instance."
  type        = string
  default     = "neokart_admin"
}

variable "db_password" {
  description = "Master password for the Amazon RDS PostgreSQL instance."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.db_password) >= 12
    error_message = "db_password must be at least 12 characters long."
  }
}

variable "mq_username" {
  description = "Admin username for the Amazon MQ RabbitMQ broker."
  type        = string
  default     = "neokart_mq"
}

variable "mq_password" {
  description = "Admin password for the Amazon MQ RabbitMQ broker."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.mq_password) >= 12
    error_message = "mq_password must be at least 12 characters long."
  }
}

variable "jwt_secret" {
  description = "Optional JWT signing secret override. Leave null to auto-generate a secure 48-char secret."
  type        = string
  default     = null
  sensitive   = true
}

variable "domain_name" {
  description = "Ingress hostname configured in helm/neokart/values-prod.yaml."
  type        = string
  default     = "shop.neokart.in"
}

variable "acm_certificate_arn" {
  description = "Optional ACM certificate ARN for HTTPS termination on the AWS ALB."
  type        = string
  default     = ""
}

variable "github_repository" {
  description = "GitHub repository allowed to assume the OIDC deployment role (owner/repo)."
  type        = string
  default     = "varun0981/NEOKART"
}

variable "create_github_oidc_provider" {
  description = "Create the account-level GitHub Actions OIDC provider (set false if it already exists in the AWS account)."
  type        = bool
  default     = true
}

variable "ecr_repositories" {
  description = "Private Amazon ECR repositories for NEOKART services."
  type        = set(string)
  default = [
    "neokart-frontend",
    "neokart-api-gateway",
    "neokart-auth-service",
    "neokart-catalog-service",
    "neokart-order-service",
    "neokart-notification-worker"
  ]
}

variable "create_ecr_repositories" {
  description = "Create the shared Amazon ECR repositories (set false when reusing existing repositories across workspaces)."
  type        = bool
  default     = false
}

variable "eks_max_size" {
  description = "Optional override for EKS managed node group maximum node count."
  type        = number
  default     = null
}
