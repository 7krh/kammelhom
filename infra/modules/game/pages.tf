# --- Pages, cards and sounds: files in S3 that only CloudFront may read. infra/deploy.sh uploads them ---

resource "aws_s3_bucket" "pages" {
  bucket = "${var.name}-pages-${data.aws_caller_identity.me.account_id}"
}

resource "aws_s3_bucket_public_access_block" "pages" {
  bucket                  = aws_s3_bucket.pages.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_policy" "pages" {
  bucket = aws_s3_bucket.pages.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect    = "Allow"
    Principal = { Service = "cloudfront.amazonaws.com" }
    Action    = ["s3:GetObject", "s3:ListBucket"] # without the list, a missing file answers 403 instead of 404
    Resource  = [aws_s3_bucket.pages.arn, "${aws_s3_bucket.pages.arn}/*"]
    # Not this one distribution by name: it must find the files open to it when it first turns to them
    Condition = { ArnLike = { "aws:SourceArn" = "arn:${data.aws_partition.current.partition}:cloudfront::${data.aws_caller_identity.me.account_id}:distribution/*" } }
  }] })
  depends_on = [aws_s3_bucket_public_access_block.pages]
}

resource "aws_cloudfront_origin_access_control" "pages" {
  name                              = "${var.name}-pages"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# A new release shows within a minute, whatever a file says about how long browsers may keep it
resource "aws_cloudfront_cache_policy" "pages" {
  name        = "${var.name}-pages"
  min_ttl     = 1
  default_ttl = 60
  max_ttl     = 60
  parameters_in_cache_key_and_forwarded_to_origin {
    enable_accept_encoding_brotli = true
    enable_accept_encoding_gzip   = true
    cookies_config { cookie_behavior = "none" }
    headers_config { header_behavior = "none" }
    query_strings_config { query_string_behavior = "none" }
  }
}

# The same headers as in server/src/app.ts
resource "aws_cloudfront_response_headers_policy" "pages" {
  name = "${var.name}-pages"
  security_headers_config {
    content_type_options { override = true }
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }
  }
  # Search engines should only know the real site
  dynamic "custom_headers_config" {
    for_each = var.developers_only ? [1] : []
    content {
      items {
        header   = "X-Robots-Tag"
        value    = "noindex"
        override = true
      }
    }
  }
}

# Nothing uses it any more. Remove it once both sites were released without it: AWS deletes no policy in use
resource "aws_cloudfront_response_headers_policy" "admin" {
  name = "${var.name}-admin"
  security_headers_config {
    content_type_options { override = true }
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }
    content_security_policy {
      override = true
      content_security_policy = join("; ", [
        "default-src 'self'",
        "img-src 'self' data: https://cdn.discordapp.com https://*.googleusercontent.com",
        "style-src 'self' 'unsafe-inline'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ])
    }
  }
  custom_headers_config {
    items {
      header   = "X-Robots-Tag"
      value    = "noindex"
      override = true
    }
  }
}
