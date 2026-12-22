#!/bin/bash

set -e

ENVIRONMENT=${1:-staging}

echo "🚀 Applying Terraform configuration for ${ENVIRONMENT}..."

cd terraform/environments/${ENVIRONMENT}

# Ensure a remote backend configuration is present so state is never stored locally
BACKEND_CONFIG="backend.hcl"
if [[ ! -f "$BACKEND_CONFIG" ]]; then
  echo "❌ Error: Remote backend configuration '${BACKEND_CONFIG}' not found in terraform/environments/${ENVIRONMENT}." >&2
  echo "   Terraform state must be stored in the remote S3 backend with DynamoDB locking." >&2
  echo "   Create '${BACKEND_CONFIG}' (see README for backend setup) before applying." >&2
  exit 1
fi

# Initialize Terraform with the remote backend configuration
echo "📦 Initializing Terraform with remote backend (${BACKEND_CONFIG})..."
terraform init -backend-config="${BACKEND_CONFIG}" -reconfigure

# Validate configuration
echo "🔍 Validating configuration..."
terraform validate

# Plan changes
echo "📊 Planning changes..."
terraform plan -out=tfplan

terraform show tfplan
echo
read -r -p "Apply this exact Terraform plan? Type 'yes' to continue: " confirmation
if [[ "$confirmation" != "yes" ]]; then
  echo "Terraform apply cancelled."
  exit 1
fi

echo "✅ Applying reviewed plan..."
terraform apply tfplan

echo "🎉 Terraform apply completed for ${ENVIRONMENT}!"