data "aws_region" "current" {}

# Everything that costs money by the hour. Without this module the site sleeps, and nothing players own is lost.

resource "aws_elasticache_serverless_cache" "live" {
  name                 = var.name
  description          = "Live tables and messages between game servers"
  engine               = "valkey"
  major_engine_version = "8"
  subnet_ids           = var.network.private
  security_group_ids   = [var.network.valkey_group]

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
  subnets                    = var.network.private
  security_groups            = [var.network.balancer_group]
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "servers" {
  name                 = var.name
  vpc_id               = var.network.vpc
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

# A private road from CloudFront to the load balancer, which has no public address
resource "aws_cloudfront_vpc_origin" "balancer" {
  vpc_origin_endpoint_config {
    name                   = var.name
    arn                    = aws_lb.this.arn
    http_port              = 80
    https_port             = 443
    origin_protocol_policy = "http-only"
    origin_ssl_protocols {
      items    = ["TLSv1.2"]
      quantity = 1
    }
  }
  # When the site goes to sleep, CloudFront must stop using this road before it is removed
  lifecycle { create_before_destroy = true }
}

# --- Game servers ---

locals {
  environment = merge(var.settings, {
    VALKEY_URL     = "rediss://${aws_elasticache_serverless_cache.live.endpoint[0].address}:${aws_elasticache_serverless_cache.live.endpoint[0].port}"
    VALKEY_CLUSTER = "true"
  })
}

resource "aws_ecs_task_definition" "game" {
  family                   = var.name
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.server_size.cpu
  memory                   = var.server_size.memory
  execution_role_arn       = var.roles.start
  task_role_arn            = var.roles.game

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
    secrets      = [for key in sort(keys(var.secrets)) : { name = key, valueFrom = var.secrets[key] }]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = var.log_group
        awslogs-region        = data.aws_region.current.region
        awslogs-stream-prefix = "game"
      }
    }
  }])
}

resource "aws_ecs_service" "game" {
  name            = "game"
  cluster         = var.cluster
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
    subnets          = var.network.public
    security_groups  = [var.network.servers_group]
    assign_public_ip = true # cheaper than a NAT gateway; the security group lets nobody in
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.servers.arn
    container_name   = "game"
    container_port   = 3001
  }

  depends_on = [aws_lb_listener.http]
  lifecycle { ignore_changes = [desired_count] } # scaling decides
}

resource "aws_appautoscaling_target" "servers" {
  service_namespace  = "ecs"
  scalable_dimension = "ecs:service:DesiredCount"
  resource_id        = "service/${var.name}/${aws_ecs_service.game.name}"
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

# --- No healthy server for three minutes: the site is down ---

resource "aws_cloudwatch_metric_alarm" "down" {
  count               = length(var.alerts_topics)
  alarm_name          = "${var.name} is down"
  alarm_description   = "Players cannot reach the game. Look at the newest lines of the log ${var.log_group}"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HealthyHostCount"
  dimensions          = { LoadBalancer = aws_lb.this.arn_suffix, TargetGroup = aws_lb_target_group.servers.arn_suffix }
  statistic           = "Maximum"
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  period              = 60
  evaluation_periods  = 3
  treat_missing_data  = "breaching"
  alarm_actions       = var.alerts_topics
  ok_actions          = var.alerts_topics
  depends_on          = [aws_ecs_service.game]
}

output "origin" {
  value = { id = aws_cloudfront_vpc_origin.balancer.id, domain = aws_lb.this.dns_name }
}
