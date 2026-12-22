data "aws_cloudfront_cache_policy" "off" { name = "Managed-CachingDisabled" }
data "aws_cloudfront_cache_policy" "on" { name = "Managed-CachingOptimized" }
data "aws_cloudfront_origin_request_policy" "all" { name = "Managed-AllViewer" }

resource "random_password" "developer_key" {
  count   = var.developers_only ? 1 : 0
  length  = 40
  special = false
}

# Lets developers in, and answers for the servers while they sleep
resource "aws_cloudfront_function" "gate" {
  count   = var.developers_only || !var.awake ? 1 : 0
  name    = "${var.name}-gate"
  runtime = "cloudfront-js-2.0"
  publish = true
  code = templatefile("${path.module}/gate.js", {
    key   = var.developers_only ? random_password.developer_key[0].result : ""
    awake = var.awake
  })
  lifecycle { create_before_destroy = true }
}

resource "aws_cloudfront_distribution" "this" {
  comment         = var.name
  enabled         = true
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_All" # the cheaper classes leave out the Middle East

  # The address of this distribution never changes, asleep or awake: Discord and Google know it
  origin {
    origin_id   = "game"
    domain_name = var.awake ? module.live[0].origin.domain : "asleep.invalid" # the gate answers, and no such place exists
    dynamic "vpc_origin_config" {
      for_each = var.awake ? [module.live[0].origin.id] : []
      content { vpc_origin_id = vpc_origin_config.value }
    }
    dynamic "custom_origin_config" {
      for_each = var.awake ? [] : [1]
      content {
        http_port              = 80
        https_port             = 443
        origin_protocol_policy = "https-only"
        origin_ssl_protocols   = ["TLSv1.2"]
      }
    }
  }

  # Pages, API and live play
  default_cache_behavior {
    target_origin_id         = "game"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.off.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all.id

    dynamic "function_association" {
      for_each = aws_cloudfront_function.gate
      content {
        event_type   = "viewer-request"
        function_arn = function_association.value.arn
      }
    }
  }

  # Cards, sounds and scripts, kept near the players
  ordered_cache_behavior {
    path_pattern           = "/assets/*"
    target_origin_id       = "game"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = data.aws_cloudfront_cache_policy.on.id

    dynamic "function_association" {
      for_each = var.awake ? [] : aws_cloudfront_function.gate
      content {
        event_type   = "viewer-request"
        function_arn = function_association.value.arn
      }
    }
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate { cloudfront_default_certificate = true }
}

output "url" {
  value = "https://${aws_cloudfront_distribution.this.domain_name}"
}

output "developer_key" {
  value     = var.developers_only ? random_password.developer_key[0].result : ""
  sensitive = true
}
