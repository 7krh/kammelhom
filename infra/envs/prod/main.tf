# The real site. Changed only by Actions > Release. The state bucket is given by `terraform init -backend-config`.
terraform {
  required_version = ">= 1.11"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.75" }
    random = { source = "hashicorp/random", version = "~> 3.7" }
  }
  backend "s3" {
    key          = "prod.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}

variable "region" { type = string }
variable "image" { type = string }
# These three come from infra/deploy.sh
variable "bundles" { type = string }
variable "release" { type = string }
variable "site_url" { type = string }
variable "awake" {
  description = "False closes the site and stops nearly all of its cost. Accounts are kept"
  type        = bool
}
variable "settings" {
  description = "Public settings such as DISCORD_CLIENT_ID, from the repository variable PROD_SETTINGS"
  type        = map(string)
  default     = {}
}
variable "owner_logins" {
  description = "Who owns the game, see OWNER_LOGINS in .env.example. A secret only so the logs of the pipeline do not show it"
  type        = string
  default     = ""
}
variable "mail_from" {
  type    = string
  default = ""
}
variable "domain" {
  description = "From the repository variable DOMAIN. Set it only when infra/bootstrap has the certificate"
  type        = string
  default     = ""
}

provider "aws" {
  region = var.region
  default_tags { tags = { project = "kammelhom", environment = "prod" } }
}

module "game" {
  source          = "../../modules/game"
  name            = "kammelhom-prod"
  image           = var.image
  bundles         = var.bundles
  release         = var.release
  site_url        = var.site_url
  awake           = var.awake
  developers_only = false
  backups         = true
  alerts          = true
  domain          = var.domain
  hosts           = ["", "www."]
  mail_from       = var.mail_from
  servers         = { min = 1, max = 4, cpu_percent = 60 }
  log_days        = 30
  api_limits      = { players = { per_second = 60, burst = 60 }, admin = { per_second = 15, burst = 20 } }
  settings        = merge({ DISCORD_ONLY = "false" }, var.settings, { OWNER_LOGINS = var.owner_logins })
}

output "url" { value = module.game.url }
# Closing the site needs to know what ran before
output "image" { value = var.image }
