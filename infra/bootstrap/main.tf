# Applied once by hand, with your own sign-in. Everything after this is done by GitHub.
#   terraform -chdir=infra/bootstrap init
#   terraform -chdir=infra/bootstrap apply -var budget_email=you@example.com
terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.75" }
  }
}

provider "aws" {
  region = var.region
  default_tags { tags = { project = "kammelhom", part = "bootstrap" } }
}

variable "region" {
  type    = string
  default = "eu-north-1"
}

variable "github_subjects" {
  description = "Who may deploy: the `sub` of GitHub's token. Repositories created after 15 July 2026 use repo:OWNER@ID/REPO@ID:..."
  type        = list(string)
  default = [
    "repo:7krh@233052430/kammelhom@1507845549:ref:refs/heads/main",
  ]
}

variable "budget_email" {
  type = string
}

variable "monthly_budget_usd" {
  type    = number
  default = 45
}

variable "domain" {
  description = "Such as example.com, bought anywhere. Write it here as the default, so a later apply does not forget it"
  type        = string
  default     = "kammelhom.app"
}

data "aws_caller_identity" "me" {}
data "aws_partition" "current" {}

locals {
  account = data.aws_caller_identity.me.account_id
  iam     = "arn:${data.aws_partition.current.partition}:iam::${local.account}"
}

# --- Terraform's memory of what exists ---

resource "aws_s3_bucket" "state" {
  bucket = "kammelhom-terraform-${local.account}"
  lifecycle { prevent_destroy = true }
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# --- Images of the game ---

resource "aws_ecr_repository" "game" {
  name                 = "kammelhom"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_ecr_lifecycle_policy" "game" {
  repository = aws_ecr_repository.game.name
  policy = jsonencode({ rules = [{
    rulePriority = 1
    description  = "Keep the last 10 builds that went to prod, however busy dev is"
    selection    = { tagStatus = "tagged", tagPrefixList = ["prod-"], countType = "imageCountMoreThan", countNumber = 10 }
    action       = { type = "expire" }
    }, {
    rulePriority = 2
    description  = "Keep the last 20 builds"
    selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 20 }
    action       = { type = "expire" }
  }] })
}

# --- GitHub signs in with a short-lived token instead of a stored key ---

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_policy_document" "trust_github" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = var.github_subjects
    }
  }
}

# Outside the kammelhom-* names on purpose: the pipeline cannot change its own role
resource "aws_iam_role" "deploy" {
  name                 = "github-deploy-kammelhom"
  assume_role_policy   = data.aws_iam_policy_document.trust_github.json
  max_session_duration = 3600
}

resource "aws_iam_role_policy_attachment" "deploy" {
  role       = aws_iam_role.deploy.name
  policy_arn = "arn:${data.aws_partition.current.partition}:iam::aws:policy/PowerUserAccess"
}

# The most any role made by the pipeline can ever do
resource "aws_iam_policy" "boundary" {
  name = "kammelhom-boundary"
  policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect   = "Allow"
    Action   = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:ConditionCheckItem"]
    Resource = "arn:${data.aws_partition.current.partition}:dynamodb:*:${local.account}:table/kammelhom-*"
    }, {
    Effect   = "Allow"
    Action   = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
    Resource = "arn:${data.aws_partition.current.partition}:sqs:*:${local.account}:kammelhom-*"
    }, {
    # The owner's button that restarts the game servers
    Effect   = "Allow"
    Action   = "ecs:UpdateService"
    Resource = "arn:${data.aws_partition.current.partition}:ecs:*:${local.account}:service/kammelhom-*/*"
    }, {
    Effect = "Allow"
    Action = [
      "ses:SendEmail",
      "ecr:GetAuthorizationToken", "ecr:BatchCheckLayerAvailability", "ecr:GetDownloadUrlForLayer", "ecr:BatchGetImage",
      "logs:CreateLogStream", "logs:PutLogEvents", "ssm:GetParameters",
    ]
    Resource = "*"
  }] })
}

data "aws_iam_policy_document" "deploy_roles" {
  statement {
    sid       = "MakeRolesOnlyInsideTheBoundary"
    actions   = ["iam:CreateRole", "iam:PutRolePolicy", "iam:AttachRolePolicy"]
    resources = ["${local.iam}:role/kammelhom-*"]
    condition {
      test     = "StringEquals"
      variable = "iam:PermissionsBoundary"
      values   = [aws_iam_policy.boundary.arn]
    }
  }
  statement {
    sid = "LookAfterThoseRoles"
    actions = [
      "iam:GetRole", "iam:GetRolePolicy", "iam:ListRolePolicies", "iam:ListAttachedRolePolicies", "iam:ListInstanceProfilesForRole",
      "iam:DeleteRole", "iam:DeleteRolePolicy", "iam:DetachRolePolicy", "iam:TagRole", "iam:UntagRole", "iam:UpdateAssumeRolePolicy",
    ]
    resources = ["${local.iam}:role/kammelhom-*"]
  }
  statement {
    sid       = "GiveThemToTheGameOnly"
    actions   = ["iam:PassRole"]
    resources = ["${local.iam}:role/kammelhom-*"]
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com", "lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "deploy_roles" {
  name   = "roles"
  role   = aws_iam_role.deploy.id
  policy = data.aws_iam_policy_document.deploy_roles.json
}

# --- The domain, shared by dev and prod ---
# It is here, and not in their own Terraform, so that no release ever waits for somebody to set name servers.
# Dev and prod only look up what is finished here, once the repository variable DOMAIN is set.

resource "aws_route53_zone" "domain" {
  count = var.domain == "" ? 0 : 1
  name  = var.domain
  lifecycle { prevent_destroy = true } # a new zone gets other name servers
}

# CloudFront reads certificates from us-east-1 only. This one renews itself while its record below exists
resource "aws_acm_certificate" "domain" {
  count                     = var.domain == "" ? 0 : 1
  region                    = "us-east-1"
  domain_name               = var.domain
  subject_alternative_names = ["*.${var.domain}"]
  validation_method         = "DNS"
  lifecycle { create_before_destroy = true }
}

# Both names of the certificate are proven by the same record
resource "aws_route53_record" "certificate" {
  count   = var.domain == "" ? 0 : 1
  zone_id = aws_route53_zone.domain[0].id
  name    = tolist(aws_acm_certificate.domain[0].domain_validation_options)[0].resource_record_name
  type    = tolist(aws_acm_certificate.domain[0].domain_validation_options)[0].resource_record_type
  records = [tolist(aws_acm_certificate.domain[0].domain_validation_options)[0].resource_record_value]
  ttl     = 300
}

# --- Mail from the domain ---

resource "aws_sesv2_email_identity" "domain" {
  count          = var.domain == "" ? 0 : 1
  email_identity = var.domain
}

# DKIM: SES signs every mail, and these records hold its public keys
resource "aws_route53_record" "dkim" {
  count   = var.domain == "" ? 0 : 3
  zone_id = aws_route53_zone.domain[0].id
  name    = "${aws_sesv2_email_identity.domain[0].dkim_signing_attributes[0].tokens[count.index]}._domainkey.${var.domain}"
  type    = "CNAME"
  records = ["${aws_sesv2_email_identity.domain[0].dkim_signing_attributes[0].tokens[count.index]}.dkim.amazonses.com"]
  ttl     = 300
}

# Bounces go to mail.<domain>, which SES reads
resource "aws_sesv2_email_identity_mail_from_attributes" "domain" {
  count            = var.domain == "" ? 0 : 1
  email_identity   = aws_sesv2_email_identity.domain[0].email_identity
  mail_from_domain = "mail.${var.domain}"
}

# SPF for that address, and DMARC: mail that only pretends to be from the domain is spam
resource "aws_route53_record" "mail" {
  for_each = var.domain == "" ? {} : {
    MX    = { name = "mail", type = "MX", value = "10 feedback-smtp.${var.region}.amazonses.com" }
    SPF   = { name = "mail", type = "TXT", value = "v=spf1 include:amazonses.com ~all" }
    DMARC = { name = "_dmarc", type = "TXT", value = "v=DMARC1; p=quarantine" }
  }
  zone_id = aws_route53_zone.domain[0].id
  name    = "${each.value.name}.${var.domain}"
  type    = each.value.type
  records = [each.value.value]
  ttl     = 300
}

output "name_servers" {
  description = "Give these to the company that sold the domain, within 72 hours: after that AWS stops checking"
  value       = var.domain == "" ? [] : aws_route53_zone.domain[0].name_servers
}

# --- Tell a person before the bill grows. It does not stop spending ---

resource "aws_budgets_budget" "month" {
  name         = "kammelhom"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # What is used up, also while free credits still pay for it
  cost_types {
    include_credit = false
    include_refund = false
  }

  dynamic "notification" {
    for_each = { half = [50, "ACTUAL"], most = [80, "ACTUAL"], all = [100, "ACTUAL"], soon = [100, "FORECASTED"] }
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value[0]
      threshold_type             = "PERCENTAGE"
      notification_type          = notification.value[1]
      subscriber_email_addresses = [var.budget_email]
    }
  }
}

output "github_variables" {
  description = "Set these as repository variables on GitHub. None of them is secret."
  value = {
    AWS_REGION      = var.region
    AWS_DEPLOY_ROLE = aws_iam_role.deploy.arn
    ECR_REPOSITORY  = aws_ecr_repository.game.repository_url
    TF_STATE_BUCKET = aws_s3_bucket.state.bucket
  }
}
