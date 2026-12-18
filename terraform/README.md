# Infrastructure as Code (Terraform)

## Overview

This directory contains Terraform configurations for the Carbon Ledger infrastructure.

## Modules

Each module has its own README with full input/output documentation (terraform-docs style tables) and usage examples.

| Module | Description | Documentation |
|--------|-------------|---------------|
| `postgres` | PostgreSQL database (RDS) | [modules/postgres/README.md](modules/postgres/README.md) |
| `redis` | Redis cache (ElastiCache) | [modules/redis/README.md](modules/redis/README.md) |
| `load-balancer` | API load balancer (ALB) | [modules/load-balancer/README.md](modules/load-balancer/README.md) |
| `cdn` | Frontend CDN (CloudFront + S3) | [modules/cdn/README.md](modules/cdn/README.md) |

## Environments

| Environment | Description | URL | Example tfvars |
|-------------|-------------|-----|----------------|
| `staging` | Staging environment | staging.carbonledger.com | [environments/staging/terraform.tfvars.example](environments/staging/terraform.tfvars.example) |
| `production` | Production environment | carbonledger.com | [environments/production/terraform.tfvars.example](environments/production/terraform.tfvars.example) |

## Prerequisites

- Terraform >= 1.0.0
- AWS CLI configured with appropriate credentials
- Remote state backend provisioned (see [Remote State Backend](#remote-state-backend))

## Remote State Backend

Terraform state is stored remotely in S3 with state locking provided by DynamoDB. Each environment uses its own state key within the shared bucket.

### Backend resources

Create the following resources once per AWS account (e.g. via the AWS CLI or a bootstrap stack):

```bash
# S3 bucket for state (versioning + encryption enabled)
aws s3api create-bucket \
  --bucket carbon-ledger-terraform-state \
  --region us-east-1

aws s3api put-bucket-versioning \
  --bucket carbon-ledger-terraform-state \
  --versioning-configuration Status=Enabled

aws s3api put-bucket-encryption \
  --bucket carbon-ledger-terraform-state \
  --server-side-encryption-configuration \
  '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'

aws s3api put-public-access-block \
  --bucket carbon-ledger-terraform-state \
  --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

# DynamoDB table for state locking
aws dynamodb create-table \
  --table-name carbon-ledger-terraform-locks \
  --attribute-definitions AttributeName=LockID,AttributeType=S \
  --key-schema AttributeName=LockID,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST
```

### Backend configuration

Each environment directory contains a `backend.tf` with a partial `backend "s3"` block. The environment-specific values are supplied at init time via a backend config file:

```hcl
# terraform/environments/staging/backend.tf
terraform {
  backend "s3" {}
}
```

```hcl
# terraform/environments/staging/backend.hcl
bucket         = "carbon-ledger-terraform-state"
key            = "staging/terraform.tfstate"
region         = "us-east-1"
encrypt        = true
dynamodb_table = "carbon-ledger-terraform-locks"
```

Use a distinct `key` per environment (e.g. `staging/terraform.tfstate`, `production/terraform.tfstate`).

## Usage

### Initialize

```bash
cd terraform/environments/staging
terraform init -backend-config=backend.hcl
terraform plan
terraform apply
terraform destroy
terraform plan
# Check the cost estimation output
infracost breakdown --path=.
```

### Migrating existing local state

If you previously ran Terraform with local state (`terraform.tfstate` in the environment directory), migrate it to the remote backend after adding the backend configuration:

```bash
cd terraform/environments/staging
terraform init -backend-config=backend.hcl -migrate-state
```

Terraform will prompt to copy the existing local state to the S3 bucket; confirm with `yes`. Verify the migration succeeded with `terraform state list`, then remove the local `terraform.tfstate` and `terraform.tfstate.backup` files. Commit the updated `.terraform.lock.hcl` if it changed.

### Using example tfvars

Copy the example tfvars file for your environment and adjust values as needed:

```bash
cd terraform/environments/staging
cp terraform.tfvars.example terraform.tfvars
# Edit terraform.tfvars with your values
terraform plan -var-file=terraform.tfvars
```

## Documentation

Module documentation is generated in [terraform-docs](https://terraform-docs.io/) format. To regenerate the tables after changing variables or outputs:

```bash
terraform-docs markdown table --output-file README.md modules/postgres
terraform-docs markdown table --output-file README.md modules/redis
terraform-docs markdown table --output-file README.md modules/load-balancer
terraform-docs markdown table --output-file README.md modules/cdn