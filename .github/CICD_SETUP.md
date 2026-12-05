# CI/CD setup

The CI workflow runs on pushes and pull requests targeting `main`. The deployment workflow publishes all six service images to Amazon ECR and deploys the Helm release to EKS on pushes to `main` or a manual dispatch from `main`.

## GitHub repository configuration

In **Settings → Secrets and variables → Actions**, add these repository secrets:

| Secret | Purpose |
| --- | --- |
| `AWS_ACCESS_KEY_ID` | Access key for the AWS deployment identity |
| `AWS_SECRET_ACCESS_KEY` | Secret key for the AWS deployment identity |

Add these repository variables:

| Variable | Purpose |
| --- | --- |
| `AWS_REGION` | AWS region for ECR and EKS; defaults to `ap-south-1` when unset |
| `EKS_CLUSTER_NAME` | EKS cluster name; defaults to `neokart-eks` when unset |

The AWS identity needs permission to push images to the six ECR repositories, describe the AWS account, and update the kubeconfig for the cluster. It also needs Kubernetes authorization to deploy the Helm release in the `neokart` namespace.

Create these ECR repositories in the configured region before the first deployment:

- `neokart-frontend`
- `neokart-api-gateway`
- `neokart-auth-service`
- `neokart-catalog-service`
- `neokart-order-service`
- `neokart-notification-worker`

Configure the repositories to allow the workflow to update the `latest` tag (for example, `IMMUTABLE_WITH_EXCLUSION` with `latest` excluded) and enable image scanning on push. The EKS node role also needs permission to pull images from these private repositories.

The target EKS cluster must already exist and have the required networking, ingress controller, and runtime Kubernetes secret (`neokart-runtime`) configured for the chart.
