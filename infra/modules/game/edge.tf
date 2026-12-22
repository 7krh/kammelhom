data "aws_cloudfront_cache_policy" "off" { name = "Managed-CachingDisabled" }
data "aws_cloudfront_cache_policy" "on" { name = "Managed-CachingOptimized" }
data "aws_cloudfront_origin_request_policy" "all" { name = "Managed-AllViewer" }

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
  depends_on = [aws_internet_gateway.this]
}

resource "random_password" "developer_key" {
  count   = var.developers_only ? 1 : 0
  length  = 40
  special = false
}

resource "aws_cloudfront_function" "developers_only" {
  count   = var.developers_only ? 1 : 0
  name    = "${var.name}-developers-only"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = templatefile("${path.module}/developers-only.js", { key = random_password.developer_key[0].result })
}

resource "aws_cloudfront_distribution" "this" {
  comment         = var.name
  enabled         = true
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_All" # the cheaper classes leave out the Middle East

  origin {
    origin_id   = "game"
    domain_name = aws_lb.this.dns_name
    vpc_origin_config { vpc_origin_id = aws_cloudfront_vpc_origin.balancer.id }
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
      for_each = aws_cloudfront_function.developers_only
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
