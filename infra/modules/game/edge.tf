data "aws_cloudfront_cache_policy" "off" { name = "Managed-CachingDisabled" }
data "aws_cloudfront_cache_policy" "on" { name = "Managed-CachingOptimized" }
# Also tells the servers the country of the player
data "aws_cloudfront_origin_request_policy" "all" { name = "Managed-AllViewerAndCloudFrontHeaders-2022-06" }

locals {
  # Asleep, dev only has no game servers. The real site is closed for everyone, menu included
  closed = !var.awake && !var.developers_only
  public = "${path.module}/../../../client/public"

  hosts = var.domain == "" ? [] : [for host in var.hosts : "${host}${var.domain}"]
  url   = "https://${var.domain == "" ? aws_cloudfront_distribution.this.domain_name : local.hosts[0]}"
  # The same address for the code behind CloudFront, which must be ready before CloudFront turns to it
  known_url = var.domain == "" ? var.site_url : "https://${local.hosts[0]}"

  # What is never kept near the players. The first pattern that fits counts
  live_paths = concat([
    { path = "/api/auth/*/callback", to = "api-or-game", reads = true },
    { path = "/api/door/callback", to = "api-or-game", reads = true },
    { path = "/api/*", to = "api", reads = false },
    { path = "/server/api/*", to = "game", reads = false },
    { path = "/socket.io/*", to = "game", reads = false },
  ], var.developers_only ? [{ path = "/activity-*", to = "game", reads = false }] : [])

  gate = {
    awake      = var.awake
    closed     = local.closed
    host       = var.domain == "" ? "" : local.hosts[0]
    api_host   = local.api_host
    discord_id = lookup(var.settings, "DISCORD_CLIENT_ID", "")
    # The pages of a release and this list come from the same commit
    files     = jsonencode([for file in fileset(local.public, "*") : file if file != "404.html"])
    not_found = file("${local.public}/404.html")
  }
}

# Not ready yet: the plan fails here and nothing changes
data "aws_acm_certificate" "domain" {
  count       = var.domain == "" ? 0 : 1
  region      = "us-east-1"
  domain      = var.domain
  statuses    = ["ISSUED"]
  most_recent = true
}

data "aws_route53_zone" "domain" {
  count = var.domain == "" ? 0 : 1
  name  = var.domain
}

resource "aws_route53_record" "site" {
  for_each = { for pair in setproduct(local.hosts, ["A", "AAAA"]) : join(" ", pair) => { name = pair[0], type = pair[1] } }
  zone_id  = data.aws_route53_zone.domain[0].id
  name     = each.value.name
  type     = each.value.type
  alias {
    name                   = aws_cloudfront_distribution.this.domain_name
    zone_id                = aws_cloudfront_distribution.this.hosted_zone_id
    evaluate_target_health = false
  }
}

resource "random_password" "developer_key" {
  count   = var.developers_only ? 1 : 0
  length  = 40
  special = false
}

# Lets developers in, leads other addresses to the domain, finds the right file or server, and answers while the site sleeps.
# A change makes a new function with a new name, so that CloudFront takes it up together with its own changes
resource "aws_cloudfront_function" "gate" {
  count   = 1 # there was a time without it. Without this line the first step of deploy.sh fails on the renaming
  name    = "${var.name}-gate-${substr(md5(join(" ", concat([filemd5("${path.module}/gate.js")], [for value in values(local.gate) : tostring(value)]))), 0, 8)}"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = templatefile("${path.module}/gate.js", merge(local.gate, { key = var.developers_only ? random_password.developer_key[0].result : "" }))
  lifecycle { create_before_destroy = true }
}

resource "aws_cloudfront_distribution" "this" {
  comment         = var.name
  enabled         = true
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_All" # the cheaper classes leave out the Middle East

  aliases = local.hosts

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

  origin {
    origin_id                = "pages"
    domain_name              = aws_s3_bucket.pages.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.pages.id
  }

  origin {
    origin_id   = "api"
    domain_name = local.api_host
    custom_header {
      name  = "x-origin-secret"
      value = random_password.edge.result
    }
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }

  # Players who come back from Discord or Google cannot try again by themselves
  origin_group {
    origin_id = "api-or-game"
    failover_criteria { status_codes = [500, 502, 503, 504] }
    member { origin_id = "api" }
    member { origin_id = "game" }
  }

  # Pages
  default_cache_behavior {
    target_origin_id           = "pages"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = aws_cloudfront_cache_policy.pages.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.pages.id
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.gate[0].arn
    }
  }

  ordered_cache_behavior {
    path_pattern             = "/admin"
    target_origin_id         = "api"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.off.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all.id
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.gate[0].arn
    }
  }

  # Cards, sounds and scripts, kept near the players
  ordered_cache_behavior {
    path_pattern               = "/assets/*"
    target_origin_id           = "pages"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.on.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.pages.id

    dynamic "function_association" {
      for_each = local.closed || var.domain != "" ? aws_cloudfront_function.gate : []
      content {
        event_type   = "viewer-request"
        function_arn = function_association.value.arn
      }
    }
  }

  # API and live play
  dynamic "ordered_cache_behavior" {
    for_each = local.live_paths
    content {
      path_pattern             = ordered_cache_behavior.value.path
      target_origin_id         = ordered_cache_behavior.value.to
      viewer_protocol_policy   = "redirect-to-https"
      allowed_methods          = concat(["GET", "HEAD", "OPTIONS"], ordered_cache_behavior.value.reads ? [] : ["PUT", "POST", "PATCH", "DELETE"])
      cached_methods           = ["GET", "HEAD", "OPTIONS"]
      cache_policy_id          = data.aws_cloudfront_cache_policy.off.id
      origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all.id
      function_association {
        event_type   = "viewer-request"
        function_arn = aws_cloudfront_function.gate[0].arn
      }
    }
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate {
    cloudfront_default_certificate = var.domain == ""
    acm_certificate_arn            = one(data.aws_acm_certificate.domain[*].arn)
    ssl_support_method             = var.domain == "" ? null : "sni-only"
    minimum_protocol_version       = var.domain == "" ? null : "TLSv1.2_2021"
  }

  # Everything behind it works before players are sent there
  depends_on = [aws_s3_bucket_policy.pages, aws_apigatewayv2_stage.this, aws_lambda_permission.api]
}

output "url" {
  value = local.url
}

output "developer_key" {
  value     = var.developers_only ? random_password.developer_key[0].result : ""
  sensitive = true
}
