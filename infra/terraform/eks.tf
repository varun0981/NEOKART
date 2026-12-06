module "eks" {
  source  = "terraform-aws-modules/eks/aws"
  version = "~> 21.30"

  name               = "${local.name_prefix}-eks"
  kubernetes_version = var.eks_cluster_version

  endpoint_public_access                   = true
  authentication_mode                      = "API"
  enable_cluster_creator_admin_permissions = true

  vpc_id     = module.vpc.vpc_id
  subnet_ids = module.vpc.private_subnets

  addons = {
    coredns = {
      most_recent = true
    }
    kube-proxy = {
      most_recent = true
    }
    vpc-cni = {
      most_recent    = true
      before_compute = true
    }
    aws-ebs-csi-driver = {
      most_recent = true
    }
    eks-pod-identity-agent = {
      most_recent    = true
      before_compute = true
    }
  }

  eks_managed_node_groups = {
    general = {
      name            = "${local.name_prefix}-nodes"
      use_name_prefix = false

      ami_type       = "AL2023_x86_64_STANDARD"
      instance_types = local.env_config.node_instance_types
      capacity_type  = local.env_config.node_capacity_type

      min_size     = local.env_config.node_min_size
      max_size     = coalesce(var.eks_max_size, local.env_config.node_max_size)
      desired_size = local.env_config.node_desired_size

      disk_size  = 30
      subnet_ids = module.vpc.private_subnets

      labels = {
        Environment = local.workspace
        Workload    = "general"
      }
    }
  }
}
