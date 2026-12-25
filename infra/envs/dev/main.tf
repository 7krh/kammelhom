# Changed by the pipeline on every push. The state bucket is given by `terraform init -backend-config`.
terraform {
  required_version = ">= 1.11"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.75" }
    random = { source = "hashicorp/random", version = "~> 3.7" }
  }
  backend "s3" {
    key          = "dev.tfstate"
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
  description = "Dev sleeps when nobody needs it: about $0 an hour instead of 5 cents. Its menu and admin page stay up"
  type        = bool
}
variable "settings" {
  description = "Public settings such as DISCORD_CLIENT_ID, from the repository variable DEV_SETTINGS"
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
  default_tags { tags = { project = "kammelhom", environment = "dev" } }
}

module "game" {
  source          = "../../modules/game"
  name            = "kammelhom-dev"
  image           = var.image
  bundles         = var.bundles
  release         = var.release
  site_url        = var.site_url
  awake           = var.awake
  developers_only = true
  backups         = false
  alerts          = false
  domain          = var.domain
  hosts           = ["dev."]
  mail_from       = var.mail_from
  servers         = { min = 1, max = 3, cpu_percent = 60 }
  api_limits      = { players = { per_second = 10, burst = 20 }, admin = { per_second = 5, burst = 10 } }
  settings        = merge({ DISCORD_ONLY = "false", WAKE_PAGE = "https://github.com/7krh/kammelhom/actions/workflows/dev-site.yml" }, var.settings, { OWNER_LOGINS = var.owner_logins })
}

output "url" { value = module.game.url }
output "developer_key" {
  value     = module.game.developer_key
  sensitive = true
}
# Waking up needs to know what ran before
output "image" { value = var.image }
