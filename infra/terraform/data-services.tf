resource "aws_security_group" "rds" {
  name        = "${local.name_prefix}-rds-sg"
  description = "Allow PostgreSQL access only from EKS worker nodes"
  vpc_id      = module.vpc.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "rds_from_eks" {
  security_group_id            = aws_security_group.rds.id
  description                  = "PostgreSQL from EKS nodes"
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
  referenced_security_group_id = module.eks.node_security_group_id
}

resource "aws_security_group" "redis" {
  name        = "${local.name_prefix}-redis-sg"
  description = "Allow Redis access only from EKS worker nodes"
  vpc_id      = module.vpc.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "redis_from_eks" {
  security_group_id            = aws_security_group.redis.id
  description                  = "Redis from EKS nodes"
  from_port                    = 6379
  to_port                      = 6379
  ip_protocol                  = "tcp"
  referenced_security_group_id = module.eks.node_security_group_id
}

resource "aws_security_group" "mq" {
  name        = "${local.name_prefix}-mq-sg"
  description = "Allow RabbitMQ AMQPS access only from EKS worker nodes"
  vpc_id      = module.vpc.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "mq_from_eks" {
  security_group_id            = aws_security_group.mq.id
  description                  = "AMQPS from EKS nodes"
  from_port                    = 5671
  to_port                      = 5671
  ip_protocol                  = "tcp"
  referenced_security_group_id = module.eks.node_security_group_id
}

resource "aws_db_instance" "postgres" {
  identifier     = "${local.name_prefix}-postgres"
  engine         = "postgres"
  engine_version = "17"
  instance_class = local.env_config.rds_instance_class

  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  db_name  = "neokart"
  username = var.db_username
  password = var.db_password

  db_subnet_group_name   = module.vpc.database_subnet_group_name
  vpc_security_group_ids = [aws_security_group.rds.id]
  multi_az               = local.env_config.rds_multi_az
  publicly_accessible    = false
  skip_final_snapshot    = true
  deletion_protection    = false
}

resource "aws_elasticache_subnet_group" "redis" {
  name       = "${local.name_prefix}-redis-subnets"
  subnet_ids = module.vpc.database_subnets
}

resource "aws_elasticache_cluster" "redis" {
  cluster_id           = "${local.name_prefix}-redis"
  engine               = "redis"
  engine_version       = "7.1"
  node_type            = local.env_config.redis_node_type
  num_cache_nodes      = 1
  parameter_group_name = "default.redis7"
  port                 = 6379

  subnet_group_name  = aws_elasticache_subnet_group.redis.name
  security_group_ids = [aws_security_group.redis.id]
}

resource "aws_mq_broker" "rabbitmq" {
  broker_name                = "${local.name_prefix}-rabbitmq"
  engine_type                = "RabbitMQ"
  engine_version             = "3.13"
  host_instance_type         = local.env_config.mq_instance_type
  deployment_mode            = local.env_config.mq_deployment_mode
  publicly_accessible        = false
  auto_minor_version_upgrade = true

  subnet_ids      = [module.vpc.private_subnets[0]]
  security_groups = [aws_security_group.mq.id]

  user {
    username = var.mq_username
    password = var.mq_password
  }
}

resource "random_password" "jwt_secret" {
  length  = 48
  special = false
}

locals {
  resolved_jwt_secret  = coalesce(var.jwt_secret, random_password.jwt_secret.result)
  encoded_db_password  = urlencode(var.db_password)
  encoded_mq_password  = urlencode(var.mq_password)
  auth_database_url    = "postgres://${var.db_username}:${local.encoded_db_password}@${aws_db_instance.postgres.endpoint}/auth_db?uselibpqcompat=true&sslmode=require"
  catalog_database_url = "postgres://${var.db_username}:${local.encoded_db_password}@${aws_db_instance.postgres.endpoint}/catalog_db?uselibpqcompat=true&sslmode=require"
  order_database_url   = "postgres://${var.db_username}:${local.encoded_db_password}@${aws_db_instance.postgres.endpoint}/order_db?uselibpqcompat=true&sslmode=require"
  redis_url            = "redis://${aws_elasticache_cluster.redis.cache_nodes[0].address}:6379"
  rabbitmq_endpoint    = aws_mq_broker.rabbitmq.instances[0].endpoints[0]
  rabbitmq_url         = replace(local.rabbitmq_endpoint, "amqps://", "amqps://${var.mq_username}:${local.encoded_mq_password}@")
}

resource "aws_secretsmanager_secret" "runtime" {
  name                    = "${local.name_prefix}/runtime-secrets"
  description             = "NEOKART runtime database, cache, broker, and JWT secrets"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "runtime" {
  secret_id = aws_secretsmanager_secret.runtime.id
  secret_string = jsonencode({
    JWT_SECRET           = local.resolved_jwt_secret
    AUTH_DATABASE_URL    = local.auth_database_url
    CATALOG_DATABASE_URL = local.catalog_database_url
    ORDER_DATABASE_URL   = local.order_database_url
    REDIS_URL            = local.redis_url
    RABBITMQ_URL         = local.rabbitmq_url
  })
}
