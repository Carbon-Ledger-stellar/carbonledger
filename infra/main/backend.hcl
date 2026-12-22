# Pass this file to terraform init:
#   terraform init -backend-config=backend.hcl
#
# This configures the S3 remote backend with DynamoDB state locking so the
# team shares a single, locked, encrypted state instead of local state files.
#
# Prerequisites:
#   1. Run the bootstrap module (infra/bootstrap) once to create the state
#      bucket, the DynamoDB lock table, and the IAM permissions.
#   2. Copy the bucket name and lock table name from the bootstrap outputs
#      (terraform output in infra/bootstrap) and replace the placeholders
#      below with your real AWS account ID / bucket name.
#
# The key uses the Terraform workspace name so staging and production each get
# their own isolated state file:
#   carbonledger/staging/terraform.tfstate
#   carbonledger/production/terraform.tfstate
#
# Terraform automatically substitutes ${terraform.workspace} in the key when
# workspaces are used, so a single backend.hcl covers both environments.
#
# Migrating existing local state:
#   If you already have a local terraform.tfstate in this directory, run:
#     terraform init -backend-config=backend.hcl -migrate-state
#   Terraform will prompt you to copy the existing local state to the S3
#   backend. Confirm with "yes". After migration, verify with:
#     terraform state list
#   and then delete the local terraform.tfstate / terraform.tfstate.backup files.
#
# Subsequent runs only need:
#   terraform init -backend-config=backend.hcl

bucket         = "carbonledger-terraform-state-<ACCOUNT_ID>"
key            = "carbonledger/${terraform.workspace}/terraform.tfstate"
region         = "us-east-1"
dynamodb_table = "carbonledger-terraform-lock"
encrypt        = true