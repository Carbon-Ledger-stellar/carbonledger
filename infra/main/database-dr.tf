################################################################################
# Cross-Region RDS Read Replica & Route 53 DNS Failover (#1816)
#
# Uses provider `aws.dr` (var.dr_region, defined in storage-dr.tf) to provision
# an asynchronous cross-region PostgreSQL read replica and optional Route 53
# health-checked failover DNS records.
################################################################################

variable "route53_zone_id" {
  description = "Route 53 hosted zone ID for automated RDS DNS failover. Leave empty to skip DNS records."
  type        = string
  default     = ""
}

variable "db_failover_domain" {
  description = "DNS name (e.g. db.carbonledger.io) managed by Route 53 failover routing."
  type        = string
  default     = ""
}

variable "api_health_fqdn" {
  description = "Public HTTPS FQDN checked by Route 53 before failing over primary database DNS."
  type        = string
  default     = ""
}

resource "aws_db_instance" "postgres_replica" {
  provider = aws.dr

  identifier              = "${local.name}-postgres-replica"
  replicate_source_db     = aws_db_instance.postgres.arn
  instance_class          = var.db_instance_class
  storage_encrypted       = true
  backup_retention_period = 7
  skip_final_snapshot     = true
  publicly_accessible     = false

  tags = {
    Name    = "${local.name}-postgres-replica"
    Purpose = "disaster-recovery"
  }
}

resource "aws_route53_health_check" "db_primary" {
  count = var.route53_zone_id != "" && var.api_health_fqdn != "" ? 1 : 0

  fqdn              = var.api_health_fqdn
  port              = 443
  type              = "HTTPS"
  resource_path     = "/health/ready"
  failure_threshold = 3
  request_interval  = 30

  tags = {
    Name = "${local.name}-db-primary-health"
  }
}

resource "aws_route53_record" "db_primary" {
  count = var.route53_zone_id != "" && var.db_failover_domain != "" && var.api_health_fqdn != "" ? 1 : 0

  zone_id         = var.route53_zone_id
  name            = var.db_failover_domain
  type            = "CNAME"
  ttl             = 60
  set_identifier  = "primary"
  records         = [aws_db_instance.postgres.address]
  health_check_id = aws_route53_health_check.db_primary[0].id

  failover_routing_policy {
    type = "PRIMARY"
  }
}

resource "aws_route53_record" "db_secondary" {
  count = var.route53_zone_id != "" && var.db_failover_domain != "" && var.api_health_fqdn != "" ? 1 : 0

  zone_id        = var.route53_zone_id
  name           = var.db_failover_domain
  type           = "CNAME"
  ttl            = 60
  set_identifier = "secondary"
  records        = [aws_db_instance.postgres_replica.address]

  failover_routing_policy {
    type = "SECONDARY"
  }
}

output "db_replica_endpoint" {
  description = "Endpoint of the cross-region RDS PostgreSQL read replica"
  value       = aws_db_instance.postgres_replica.endpoint
}

output "db_replica_arn" {
  description = "ARN of the cross-region RDS PostgreSQL read replica"
  value       = aws_db_instance.postgres_replica.arn
}
