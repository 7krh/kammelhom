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

provider "aws" {
  region = var.region
  default_tags { tags = { project = "kammelhom", environment = "dev" } }
}

module "game" {
  source          = "../../modules/game"
  name            = "kammelhom-dev"
  image           = var.image
  developers_only = true
  servers         = { min = 1, max = 3, cpu_percent = 60 }
  settings        = { DISCORD_ONLY = "false" }
}

output "url" { value = module.game.url }
output "developer_key" {
  value     = module.game.developer_key
  sensitive = true
}
