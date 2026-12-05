pipeline {
    agent any

    options {
        skipDefaultCheckout(true)
        disableConcurrentBuilds()
        timestamps()
        timeout(time: 60, unit: 'MINUTES')
    }

    parameters {
        string(
            name: 'GIT_COMMIT',
            defaultValue: 'latest',
            description: 'Image tag to build; use the commit SHA for automated deployments.'
        )
    }

    environment {
        AWS_REGION = 'ap-south-1'
        AWS_ACCOUNT_ID = credentials('aws-account-id')
        ECR_REGISTRY = "${env.AWS_ACCOUNT_ID}.dkr.ecr.${env.AWS_REGION}.amazonaws.com"
        EKS_CLUSTER = 'neokart-eks'
        IMAGE_TAG = "${params.GIT_COMMIT?.trim() ?: env.BUILD_NUMBER}"
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Parallel Lint & Build') {
            steps {
                script {
                    // This monorepo has one root lockfile; install once before parallel checks.
                    sh 'npm ci'

                    def serviceChecks = [:]
                    serviceChecks['frontend'] = {
                        stage('frontend') {
                            dir('frontend') {
                                sh 'npm run build'
                            }
                        }
                    }
                    serviceChecks['api-gateway'] = {
                        stage('api-gateway') {
                            dir('api-gateway') {
                                sh 'node --check src/index.js'
                            }
                        }
                    }
                    serviceChecks['auth-service'] = {
                        stage('auth-service') {
                            dir('services/auth-service') {
                                sh 'node --check src/index.js'
                            }
                        }
                    }
                    serviceChecks['catalog-service'] = {
                        stage('catalog-service') {
                            dir('services/catalog-service') {
                                sh 'node --check src/index.js'
                            }
                        }
                    }
                    serviceChecks['order-service'] = {
                        stage('order-service') {
                            dir('services/order-service') {
                                sh 'node --check src/index.js'
                            }
                        }
                    }
                    serviceChecks['notification-worker'] = {
                        stage('notification-worker') {
                            dir('services/notification-worker') {
                                sh 'node --check src/index.js'
                            }
                        }
                    }
                    parallel serviceChecks
                }
            }
        }

        stage('Build & Push Docker Images to Amazon ECR') {
            steps {
                withAWS(credentials: 'aws-jenkins-creds', region: env.AWS_REGION) {
                    sh '''
                        set -eu
                        aws ecr get-login-password --region "$AWS_REGION" \
                          | docker login --username AWS --password-stdin "$ECR_REGISTRY"

                        docker build --tag "$ECR_REGISTRY/neokart-frontend:$IMAGE_TAG" --tag "$ECR_REGISTRY/neokart-frontend:latest" ./frontend
                        docker push "$ECR_REGISTRY/neokart-frontend:$IMAGE_TAG"
                        docker push "$ECR_REGISTRY/neokart-frontend:latest"

                        docker build --tag "$ECR_REGISTRY/neokart-api-gateway:$IMAGE_TAG" --tag "$ECR_REGISTRY/neokart-api-gateway:latest" ./api-gateway
                        docker push "$ECR_REGISTRY/neokart-api-gateway:$IMAGE_TAG"
                        docker push "$ECR_REGISTRY/neokart-api-gateway:latest"

                        docker build --tag "$ECR_REGISTRY/neokart-auth-service:$IMAGE_TAG" --tag "$ECR_REGISTRY/neokart-auth-service:latest" ./services/auth-service
                        docker push "$ECR_REGISTRY/neokart-auth-service:$IMAGE_TAG"
                        docker push "$ECR_REGISTRY/neokart-auth-service:latest"

                        docker build --tag "$ECR_REGISTRY/neokart-catalog-service:$IMAGE_TAG" --tag "$ECR_REGISTRY/neokart-catalog-service:latest" ./services/catalog-service
                        docker push "$ECR_REGISTRY/neokart-catalog-service:$IMAGE_TAG"
                        docker push "$ECR_REGISTRY/neokart-catalog-service:latest"

                        docker build --tag "$ECR_REGISTRY/neokart-order-service:$IMAGE_TAG" --tag "$ECR_REGISTRY/neokart-order-service:latest" ./services/order-service
                        docker push "$ECR_REGISTRY/neokart-order-service:$IMAGE_TAG"
                        docker push "$ECR_REGISTRY/neokart-order-service:latest"

                        docker build --tag "$ECR_REGISTRY/neokart-notification-worker:$IMAGE_TAG" --tag "$ECR_REGISTRY/neokart-notification-worker:latest" ./services/notification-worker
                        docker push "$ECR_REGISTRY/neokart-notification-worker:$IMAGE_TAG"
                        docker push "$ECR_REGISTRY/neokart-notification-worker:latest"
                    '''
                }
            }
        }

        stage('Deploy to AWS EKS via Helm') {
            steps {
                withAWS(credentials: 'aws-jenkins-creds', region: env.AWS_REGION) {
                    sh '''
                        set -eu
                        aws eks update-kubeconfig --region "$AWS_REGION" --name "$EKS_CLUSTER"
                        helm upgrade --install neokart ./infra/helm/neokart \
                          --namespace neokart \
                          --create-namespace \
                          --set-string image.registry="$ECR_REGISTRY" \
                          --set-string image.tag="$IMAGE_TAG" \
                          --atomic \
                          --timeout 5m
                    '''
                }
            }
        }
    }

    post {
        success {
            echo 'NEOKART pipeline completed successfully: images published and EKS deployment finished.'
        }
        failure {
            echo 'NEOKART pipeline failed. Review the stage logs above for details.'
        }
        always {
            echo 'Pruning dangling Docker images on the Jenkins agent.'
            sh 'docker system prune -f || true'
        }
    }
}
