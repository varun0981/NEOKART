locals {
  workspace   = terraform.workspace
  name_prefix = "${var.project_name}-${terraform.workspace}"

  environment_configs = {
    dev = {
      node_instance_types = ["t3.medium"]
      node_min_size       = 1
      node_max_size       = 2
      node_desired_size   = 1
      node_capacity_type  = "ON_DEMAND"
      rds_instance_class  = "db.t4g.micro"
      rds_multi_az        = false
      redis_node_type     = "cache.t4g.micro"
      mq_instance_type    = "mq.m7g.medium"
      mq_deployment_mode  = "SINGLE_INSTANCE"
    }
    stage = {
      node_instance_types = ["t3.medium"]
      node_min_size       = 2
      node_max_size       = 3
      node_desired_size   = 2
      node_capacity_type  = "ON_DEMAND"
      rds_instance_class  = "db.t4g.micro"
      rds_multi_az        = false
      redis_node_type     = "cache.t4g.micro"
      mq_instance_type    = "mq.m7g.medium"
      mq_deployment_mode  = "SINGLE_INSTANCE"
    }
    prod = {
      node_instance_types = ["t3.medium"]
      node_min_size       = 2
      node_max_size       = 4
      node_desired_size   = 2
      node_capacity_type  = "ON_DEMAND"
      rds_instance_class  = "db.t4g.micro"
      rds_multi_az        = true
      redis_node_type     = "cache.t4g.micro"
      mq_instance_type    = "mq.m7g.medium"
      mq_deployment_mode  = "SINGLE_INSTANCE"
    }
  }

  env_config = lookup(local.environment_configs, local.workspace, local.environment_configs["dev"])

  common_tags = {
    Project     = var.project_name
    Environment = local.workspace
    ManagedBy   = "Terraform"
  }
}
