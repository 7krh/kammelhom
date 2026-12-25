# --- Orders wait here for a game server, jobs for the worker. What fails 5 times is put aside ---

locals {
  queues = {
    orders = { seconds_hidden = 30, wait = 20, failed_days = 14 }
    # Hidden for longer than the worker may run. Failed mail holds addresses, so it goes soon after the 4 days below
    jobs = { seconds_hidden = 120, wait = 0, failed_days = 5 }
  }
}

resource "aws_sqs_queue" "failed" {
  for_each                  = local.queues
  name                      = "${var.name}-${each.key}-failed"
  message_retention_seconds = each.value.failed_days * 86400
  sqs_managed_sse_enabled   = true
}

resource "aws_sqs_queue" "this" {
  for_each                   = local.queues
  name                       = "${var.name}-${each.key}"
  message_retention_seconds  = 4 * 86400
  visibility_timeout_seconds = each.value.seconds_hidden
  receive_wait_time_seconds  = each.value.wait
  sqs_managed_sse_enabled    = true
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.failed[each.key].arn, maxReceiveCount = 5 })
}

resource "aws_lambda_event_source_mapping" "worker" {
  event_source_arn        = aws_sqs_queue.this["jobs"].arn
  function_name           = aws_lambda_function.this["worker"].arn
  batch_size              = 1 # so a sign-in code never waits for a slow job
  function_response_types = ["ReportBatchItemFailures"]
  scaling_config { maximum_concurrency = 2 }
}

# --- The clock for chores ---

resource "aws_cloudwatch_event_rule" "chores" {
  name                = "${var.name}-chores"
  schedule_expression = "rate(10 minutes)"
}

resource "aws_cloudwatch_event_target" "chores" {
  rule       = aws_cloudwatch_event_rule.chores.name
  arn        = aws_sqs_queue.this["jobs"].arn
  input      = jsonencode({ kind = "chores" })
  depends_on = [aws_sqs_queue_policy.jobs]
}

resource "aws_sqs_queue_policy" "jobs" {
  queue_url = aws_sqs_queue.this["jobs"].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect    = "Allow"
    Principal = { Service = "events.amazonaws.com" }
    Action    = "sqs:SendMessage"
    Resource  = aws_sqs_queue.this["jobs"].arn
    Condition = { ArnEquals = { "aws:SourceArn" = aws_cloudwatch_event_rule.chores.arn } }
  }] })
}

# --- Tells a person ---

resource "aws_cloudwatch_metric_alarm" "failed" {
  for_each            = toset(var.alerts ? keys(local.queues) : [])
  alarm_name          = "${var.name} ${each.key} failed"
  alarm_description   = "Look at the messages in the queue ${aws_sqs_queue.failed[each.key].name}"
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.failed[each.key].name }
  statistic           = "Maximum"
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  period              = 300
  evaluation_periods  = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = aws_sns_topic.alerts[*].arn
}

resource "aws_cloudwatch_metric_alarm" "full" {
  for_each            = toset(var.alerts ? keys(local.lambdas) : [])
  alarm_name          = "${var.name} ${each.key} is full"
  alarm_description   = "Too many Lambdas ran at once, so some requests had to wait or failed"
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  dimensions          = { FunctionName = aws_lambda_function.this[each.key].function_name }
  statistic           = "Sum"
  comparison_operator = "GreaterThanThreshold"
  threshold           = 20 # a few now and then are normal: the game tries again
  period              = 300
  evaluation_periods  = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = aws_sns_topic.alerts[*].arn
}
