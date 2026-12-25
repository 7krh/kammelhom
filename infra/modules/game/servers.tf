# --- Accounts, ratings, seasons and results ---

locals {
  max_reads  = 200
  max_writes = 100
}

resource "aws_dynamodb_table" "game" {
  name                        = var.name
  billing_mode                = "PAY_PER_REQUEST"
  hash_key                    = "pk"
  range_key                   = "sk"
  deletion_protection_enabled = true

  dynamic "attribute" {
    for_each = ["pk", "sk", "gpk", "gsk"]
    content {
      name = attribute.value
      type = "S"
    }
  }
  global_secondary_index {
    name = "groups"
    key_schema {
      attribute_name = "gpk"
      key_type       = "HASH"
    }
    key_schema {
      attribute_name = "gsk"
      key_type       = "RANGE"
    }
    projection_type = "ALL"
    on_demand_throughput {
      max_read_request_units  = local.max_reads
      max_write_request_units = local.max_writes
    }
  }
  ttl {
    attribute_name = "ttl"
    enabled        = true
  }
  point_in_time_recovery { enabled = var.backups }

  # Every request costs money: far above what the game needs, and a flood of them stays under about $20 a day
  on_demand_throughput {
    max_read_request_units  = local.max_reads
    max_write_request_units = local.max_writes
  }
}

# --- Secrets ---

# Signs player sessions: made here, never kept in Terraform's state
ephemeral "random_password" "session" {
  length  = 64
  special = false
}

resource "aws_ssm_parameter" "session_secret" {
  name             = "/${var.name}/SESSION_SECRET"
  type             = "SecureString"
  value_wo         = ephemeral.random_password.session.result
  value_wo_version = 1 # raise it to make a new secret, which signs everyone out
}

# Empty places for keys from other companies. The owner fills them in on AWS; Terraform never sees them
resource "aws_ssm_parameter" "given" {
  for_each         = toset(["DISCORD_CLIENT_SECRET", "DISCORD_BOT_TOKEN", "GOOGLE_CLIENT_SECRET", "GITHUB_ISSUES_TOKEN", "GITHUB_SWITCH_TOKEN"])
  name             = "/${var.name}/${each.key}"
  type             = "SecureString"
  value_wo         = "unset"
  value_wo_version = 1
}

locals {
  secrets = merge(
    { SESSION_SECRET = aws_ssm_parameter.session_secret.arn },
    { for name, parameter in aws_ssm_parameter.given : name => parameter.arn }
  )
  boundary = "arn:${data.aws_partition.current.partition}:iam::${data.aws_caller_identity.me.account_id}:policy/kammelhom-boundary"
  settings = merge({
    DATA_DIR   = "/tmp/kammelhom"
    TABLE_NAME = aws_dynamodb_table.game.name
    MAIL_FROM  = var.mail_from
    PUBLIC_URL = local.known_url
  }, var.settings, { DEVELOPERS_ONLY = tostring(var.developers_only) })
  may_use_table = {
    Effect   = "Allow"
    Action   = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:ConditionCheckItem"]
    Resource = [aws_dynamodb_table.game.arn, "${aws_dynamodb_table.game.arn}/index/*"]
  }
  may_mail = var.mail_from == "" ? [] : [{
    Effect    = "Allow"
    Action    = "ses:SendEmail"
    Resource  = "*"
    Condition = { StringEquals = { "ses:FromAddress" = var.mail_from } }
  }]
  trust_tasks = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ecs-tasks.amazonaws.com" }
  }] })
}

# --- What the servers may do ---

# What ECS needs to start a server
resource "aws_iam_role" "start" {
  name                 = "${var.name}-start"
  assume_role_policy   = local.trust_tasks
  permissions_boundary = local.boundary
}

resource "aws_iam_role_policy" "start" {
  name = "start"
  role = aws_iam_role.start.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" },
    {
      Effect   = "Allow"
      Action   = ["ecr:BatchCheckLayerAvailability", "ecr:GetDownloadUrlForLayer", "ecr:BatchGetImage"]
      Resource = "arn:${data.aws_partition.current.partition}:ecr:${data.aws_region.current.region}:${data.aws_caller_identity.me.account_id}:repository/kammelhom"
    },
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.servers.arn}:*" },
    { Effect = "Allow", Action = "ssm:GetParameters", Resource = values(local.secrets) },
  ] })
}

# What the game itself may do on AWS: its own table, mail from its own address, and the queues
resource "aws_iam_role" "game" {
  name                 = "${var.name}-game"
  assume_role_policy   = local.trust_tasks
  permissions_boundary = local.boundary
}

resource "aws_iam_role_policy" "game" {
  name = "game"
  role = aws_iam_role.game.id
  policy = jsonencode({ Version = "2012-10-17", Statement = concat([
    local.may_use_table,
    { Effect = "Allow", Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage"], Resource = aws_sqs_queue.this["orders"].arn },
    { Effect = "Allow", Action = "sqs:SendMessage", Resource = aws_sqs_queue.this["jobs"].arn },
  ], local.may_mail) })
}

resource "aws_cloudwatch_log_group" "servers" {
  name              = "/${var.name}/servers"
  retention_in_days = var.log_days
}

resource "aws_ecs_cluster" "this" {
  name = var.name
}

# --- Tells a person when the site is down ---

resource "aws_sns_topic" "alerts" {
  count = var.alerts ? 1 : 0
  name  = "${var.name}-alerts"
}

# --- The part that sleeps ---

module "live" {
  source        = "./live"
  count         = var.awake ? 1 : 0
  name          = var.name
  image         = var.image
  servers       = var.servers
  server_size   = var.server_size
  valkey_limits = var.valkey_limits
  secrets       = local.secrets
  cluster       = aws_ecs_cluster.this.id
  log_group     = aws_cloudwatch_log_group.servers.name
  alerts_topics = aws_sns_topic.alerts[*].arn
  roles         = { start = aws_iam_role.start.arn, game = aws_iam_role.game.arn }
  settings = merge({ TRUST_PROXY = "2" }, local.settings, { # CloudFront and the load balancer
    ORDERS_QUEUE_URL = aws_sqs_queue.this["orders"].url
    JOBS_QUEUE_URL   = aws_sqs_queue.this["jobs"].url
  })
  network = {
    vpc            = aws_vpc.this.id
    public         = aws_subnet.servers[*].id
    private        = aws_subnet.private[*].id
    balancer_group = aws_security_group.balancer.id
    servers_group  = aws_security_group.servers.id
    valkey_group   = aws_security_group.valkey.id
  }
  depends_on = [aws_iam_role_policy.start, aws_iam_role_policy.game, aws_route_table_association.servers]
}
