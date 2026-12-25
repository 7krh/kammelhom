# --- Accounts, ranks and admin. They stay when the site sleeps, and cost nothing while nobody asks ---

locals {
  service = "${aws_ecs_cluster.this.name}/game"

  # The account runs only 10 Lambdas at once, dev and the real site together
  # Players and admin must end well before API Gateway gives up after 30 seconds: client/src/online/doors.ts counts on it
  lambdas = {
    players = {
      memory  = 1024 # the processor grows with it, and checking a password needs one
      seconds = 25
      secrets = ["SESSION_SECRET", "DISCORD_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET"]
      may     = [local.may_send]
    }
    admin = {
      memory  = 1024
      seconds = 25
      secrets = ["SESSION_SECRET", "DISCORD_BOT_TOKEN", "GITHUB_SWITCH_TOKEN"]
      may = [local.may_send, {
        Effect   = "Allow"
        Action   = "ecs:UpdateService"
        Resource = "arn:${data.aws_partition.current.partition}:ecs:${data.aws_region.current.region}:${data.aws_caller_identity.me.account_id}:service/${local.service}"
      }]
    }
    worker = {
      memory  = 512
      seconds = 60
      secrets = ["SESSION_SECRET", "GITHUB_ISSUES_TOKEN", "DISCORD_BOT_TOKEN"]
      may = concat([{
        Effect   = "Allow"
        Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
        Resource = aws_sqs_queue.this["jobs"].arn
      }], local.may_mail)
    }
  }

  may_send = {
    Effect   = "Allow"
    Action   = "sqs:SendMessage"
    Resource = [for queue in aws_sqs_queue.this : queue.arn]
  }
}

resource "aws_cloudwatch_log_group" "lambdas" {
  for_each          = local.lambdas
  name              = "/${var.name}/${each.key}"
  retention_in_days = var.log_days
}

resource "aws_iam_role" "lambdas" {
  for_each             = local.lambdas
  name                 = "${var.name}-${each.key}"
  permissions_boundary = local.boundary
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" }
  }] })
}

resource "aws_iam_role_policy" "lambdas" {
  for_each = local.lambdas
  name     = each.key
  role     = aws_iam_role.lambdas[each.key].id
  policy = jsonencode({ Version = "2012-10-17", Statement = concat([
    local.may_use_table,
    { Effect = "Allow", Action = "ssm:GetParameters", Resource = [for name in each.value.secrets : local.secrets[name]] },
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.lambdas[each.key].arn}:*" },
  ], each.value.may) })
}

resource "aws_lambda_function" "this" {
  for_each         = local.lambdas
  function_name    = "${var.name}-${each.key}"
  role             = aws_iam_role.lambdas[each.key].arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = "${var.bundles}/${each.key}.zip"
  source_code_hash = filebase64sha256("${var.bundles}/${each.key}.zip")
  memory_size      = each.value.memory
  timeout          = each.value.seconds

  environment {
    variables = merge(
      local.settings,
      {
        NODE_ENV          = "production"
        RELEASE           = var.release
        SECRET_PARAMETERS = jsonencode({ for name in each.value.secrets : name => "/${var.name}/${name}" })
      },
      # The worker does its jobs itself, and nobody calls it over the web
      each.key == "worker" ? {} : {
        EDGE_SECRET      = random_password.edge.result
        ORDERS_QUEUE_URL = aws_sqs_queue.this["orders"].url
        JOBS_QUEUE_URL   = aws_sqs_queue.this["jobs"].url
      },
      each.key == "admin" ? { RESTART_SERVICE = local.service } : {},
    )
  }
  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.lambdas[each.key].name
  }
  depends_on = [aws_iam_role_policy.lambdas]
}

# --- Their address. CloudFront sends a secret along, and they refuse whoever comes without it ---

resource "random_password" "edge" {
  length  = 48
  special = false
}

resource "aws_apigatewayv2_api" "this" {
  name          = var.name
  protocol_type = "HTTP"
}

locals {
  api_host = trimprefix(aws_apigatewayv2_api.this.api_endpoint, "https://")
  routes   = { players = "ANY /api/{proxy+}", admin = "ANY /api/admin/{proxy+}" }
}

resource "aws_apigatewayv2_integration" "this" {
  for_each               = local.routes
  api_id                 = aws_apigatewayv2_api.this.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.this[each.key].invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "this" {
  for_each  = local.routes
  api_id    = aws_apigatewayv2_api.this.id
  route_key = each.value
  target    = "integrations/${aws_apigatewayv2_integration.this[each.key].id}"
}

resource "aws_apigatewayv2_stage" "this" {
  api_id      = aws_apigatewayv2_api.this.id
  name        = "$default"
  auto_deploy = true

  dynamic "route_settings" {
    for_each = local.routes
    content {
      route_key              = route_settings.value
      throttling_rate_limit  = var.api_limits[route_settings.key].per_second
      throttling_burst_limit = var.api_limits[route_settings.key].burst
    }
  }
  depends_on = [aws_apigatewayv2_route.this]
}

resource "aws_lambda_permission" "api" {
  for_each      = local.routes
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.this[each.key].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.this.execution_arn}/*"
}
