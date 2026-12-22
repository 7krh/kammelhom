resource "aws_elasticache_serverless_cache" "live" {
  name                 = var.name
  description          = "Live tables and messages between game servers"
  engine               = "valkey"
  major_engine_version = "8"
  subnet_ids           = aws_subnet.private[*].id
  security_group_ids   = [aws_security_group.valkey.id]

  cache_usage_limits {
    data_storage {
      maximum = var.valkey_limits.storage_gb
      unit    = "GB"
    }
    ecpu_per_second { maximum = var.valkey_limits.ecpu_per_second }
  }
}

# --- Load balancer, reachable through CloudFront only ---

resource "aws_lb" "this" {
  name                       = var.name
  internal                   = true
  load_balancer_type         = "application"
  subnets                    = aws_subnet.private[*].id
  security_groups            = [aws_security_group.balancer.id]
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "servers" {
  name                 = var.name
  vpc_id               = aws_vpc.this.id
  target_type          = "ip"
  protocol             = "HTTP"
  port                 = 3001
  deregistration_delay = 5 # a stopping server hands its tables over, so there is nothing to wait for

  health_check {
    path                = "/api/health"
    interval            = 10
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.this.arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.servers.arn
  }
}

# --- Secret that signs player sessions: made here, never kept in Terraform's state ---

ephemeral "random_password" "session" {
  length  = 64
  special = false
}

resource "aws_ssm_parameter" "session_secret" {
  name             = "/${var.name}/session-secret"
  type             = "SecureString"
  value_wo         = ephemeral.random_password.session.result
  value_wo_version = 1 # raise it to make a new secret, which signs everyone out
}

# --- Game servers ---

locals {
  boundary = "arn:${data.aws_partition.current.partition}:iam::${data.aws_caller_identity.me.account_id}:policy/kammelhom-boundary"
  trust_tasks = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ecs-tasks.amazonaws.com" }
  }] })
  environment = merge({
    VALKEY_URL     = "rediss://${aws_elasticache_serverless_cache.live.endpoint[0].address}:${aws_elasticache_serverless_cache.live.endpoint[0].port}"
    VALKEY_CLUSTER = "true"
    TRUST_PROXY    = "2" # CloudFront and the load balancer
    DATA_DIR       = "/tmp/kammelhom"
  }, var.settings)
}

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
    { Effect = "Allow", Action = "ssm:GetParameters", Resource = aws_ssm_parameter.session_secret.arn },
  ] })
}

# What the game itself may do on AWS: nothing yet
resource "aws_iam_role" "game" {
  name                 = "${var.name}-game"
  assume_role_policy   = local.trust_tasks
  permissions_boundary = local.boundary
}

resource "aws_cloudwatch_log_group" "servers" {
  name              = "/${var.name}/servers"
  retention_in_days = var.log_days
}

resource "aws_ecs_cluster" "this" {
  name = var.name
}

resource "aws_ecs_task_definition" "game" {
  family                   = var.name
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.server_size.cpu
  memory                   = var.server_size.memory
  execution_role_arn       = aws_iam_role.start.arn
  task_role_arn            = aws_iam_role.game.arn

  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }

  container_definitions = jsonencode([{
    name         = "game"
    image        = var.image
    essential    = true
    stopTimeout  = 60 # time to hand its tables to another server
    portMappings = [{ containerPort = 3001, protocol = "tcp" }]
    environment  = [for key in sort(keys(local.environment)) : { name = key, value = local.environment[key] }]
    secrets      = [{ name = "SESSION_SECRET", valueFrom = aws_ssm_parameter.session_secret.arn }]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.servers.name
        awslogs-region        = data.aws_region.current.region
        awslogs-stream-prefix = "game"
      }
    }
  }])
}

resource "aws_ecs_service" "game" {
  name            = "game"
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.game.arn
  launch_type     = "FARGATE"
  desired_count   = var.servers.min

  # New servers start beside the old ones. If they do not get healthy, the last good release returns
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 30
  wait_for_steady_state              = true
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = aws_subnet.servers[*].id
    security_groups  = [aws_security_group.servers.id]
    assign_public_ip = true # cheaper than a NAT gateway; the security group lets nobody in
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.servers.arn
    container_name   = "game"
    container_port   = 3001
  }

  depends_on = [aws_lb_listener.http, aws_iam_role_policy.start, aws_route_table_association.servers]
  lifecycle { ignore_changes = [desired_count] } # scaling decides
}

resource "aws_appautoscaling_target" "servers" {
  service_namespace  = "ecs"
  scalable_dimension = "ecs:service:DesiredCount"
  resource_id        = "service/${aws_ecs_cluster.this.name}/${aws_ecs_service.game.name}"
  min_capacity       = var.servers.min
  max_capacity       = var.servers.max
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.servers.service_namespace
  scalable_dimension = aws_appautoscaling_target.servers.scalable_dimension
  resource_id        = aws_appautoscaling_target.servers.resource_id

  target_tracking_scaling_policy_configuration {
    target_value       = var.servers.cpu_percent
    scale_in_cooldown  = 300
    scale_out_cooldown = 60
    predefined_metric_specification { predefined_metric_type = "ECSServiceAverageCPUUtilization" }
  }
}
