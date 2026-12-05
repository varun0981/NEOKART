# Jenkins CI/CD setup

1. Install the Jenkins plugins **Pipeline**, **Pipeline: AWS Steps**, and **Docker Pipeline**.
2. Configure a Jenkins agent with Node.js 24 and npm, Docker Engine, AWS CLI, and Helm installed. The agent must be authorized to reach the target EKS cluster.
3. Add Jenkins credentials:
   - `aws-jenkins-creds`: credential of type **AWS Credentials** used by the Pipeline: AWS Steps plugin.
   - `aws-account-id`: Secret text containing the 12-digit AWS account ID.
4. Create a Pipeline job named **`neokart-pipeline`**, connect it to this GitHub repository, and configure it to load the root `Jenkinsfile`. Run it once manually to initialize its `GIT_COMMIT` parameter.
5. Grant the AWS identity ECR push access to the six `neokart-*` repositories and `eks:DescribeCluster` for `neokart-eks`. Ensure the repositories allow updates to the `latest` tag. Add the identity to the EKS cluster's access entries/RBAC with permission to deploy the Helm release. Ensure EKS nodes can pull from the private ECR repositories.
6. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret** and add:

   | Secret | Value |
   | --- | --- |
   | `JENKINS_URL` | Jenkins base URL reachable from GitHub-hosted runners |
   | `JENKINS_USER` | Jenkins user with permission to build `neokart-pipeline` |
   | `JENKINS_API_TOKEN` | API token for that Jenkins user |

Pushes to `main` and manual workflow dispatches invoke the Jenkins job with `GIT_COMMIT` set to the triggering GitHub SHA. The Jenkinsfile deploys using the chart at `infra/helm/neokart`.
