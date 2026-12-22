# terraform workspace select production
# terraform apply -var-file=production.tfvars -var="db_username=carbonledger" -var="db_password=<SECRET>"
#
# Environment parity policy:
#   Production uses the same resource types as staging.
#   Only instance/node sizes and retention periods differ.

# ── Compute ───────────────────────────────────────────────────────────────────
app_instance_type = "t3.medium"     # staging: t3.small

# ── Database ──────────────────────────────────────────────────────────────────
db_instance_class = "db.t3.small"   # staging: db.t3.micro

# PgBouncer pool: default_pool_size=25 + reserve=5 + admin headroom=20 = 50.
# Matches the default in variables.tf — explicit here for visibility.
postgres_max_connections = 50       # staging: 50 (same, pooler-tuned)

# ── Redis ─────────────────────────────────────────────────────────────────────
redis_node_type           = "cache.t3.small"   # staging: cache.t3.micro
enable_redis_sentinel     = true               # 3-node HA — same as staging
redis_transit_encryption  = true               # staging: false

# ── CloudWatch ────────────────────────────────────────────────────────────────
enable_cloudwatch_alarms        = true    # same as staging
cloudwatch_log_retention_days   = 90      # staging: 30
cloudwatch_alarm_email          = ""      # set to ops-alerts@carbonledger.io

# ── Secrets management ────────────────────────────────────────────────────────
# DATABASE_URL and JWT_SECRET are managed in AWS Secrets Manager and synced into
# the cluster as Kubernetes Secrets by the External Secrets Operator. They MUST
# NOT be placed in ConfigMaps — ConfigMaps are not encrypted at rest and are
# readable by anyone with cluster read access.
enable_external_secrets          = true
external_secrets_namespace       = "external-secrets"
external_secrets_service_account = "external-secrets-sa"
external_secrets_secret_store    = "aws-secrets-manager"

# KMS key used for envelope encryption of Kubernetes Secrets at rest.
# The EKS cluster's encryption_config must reference this key.
secrets_kms_key_arn = "arn:aws:kms:us-east-1:000000000000:key/REPLACE_WITH_PRODUCTION_KMS_KEY_ID"

# AWS Secrets Manager paths holding the sensitive application values.
database_url_secret_name = "carbonledger/production/database-url"
jwt_secret_name          = "carbonledger/production/jwt-secret"