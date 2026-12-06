resource "aws_ecr_repository" "services" {
  for_each = var.create_ecr_repositories ? var.ecr_repositories : toset([])

  name                 = each.value
  image_tag_mutability = "MUTABLE"
  force_delete         = true

  image_scanning_configuration {
    scan_on_push = true
  }
}

data "aws_ecr_repository" "services" {
  for_each = var.create_ecr_repositories ? toset([]) : var.ecr_repositories

  name = each.value
}

locals {
  ecr_repositories = {
    for name in var.ecr_repositories : name => {
      arn            = var.create_ecr_repositories ? aws_ecr_repository.services[name].arn : data.aws_ecr_repository.services[name].arn
      repository_url = var.create_ecr_repositories ? aws_ecr_repository.services[name].repository_url : data.aws_ecr_repository.services[name].repository_url
    }
  }
}

resource "aws_ecr_lifecycle_policy" "services" {
  for_each   = aws_ecr_repository.services
  repository = each.value.name

  policy = jsonencode({
    rules = [
      {
        rulePriority = 1
        description  = "Retain the last 10 pushed images"
        selection = {
          tagStatus   = "any"
          countType   = "imageCountMoreThan"
          countNumber = 10
        }
        action = {
          type = "expire"
        }
      }
    ]
  })
}
