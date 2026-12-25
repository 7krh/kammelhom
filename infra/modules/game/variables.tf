terraform {
  required_version = ">= 1.11"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.75" }
    random = { source = "hashicorp/random", version = "~> 3.7" }
  }
}

variable "name" {
  description = "Starts every name, for example kammelhom-dev"
  type        = string
}

variable "image" {
  description = "The game image, with its digest"
  type        = string
}

variable "bundles" {
  description = "Folder with players.zip, admin.zip and worker.zip out of that same image. infra/deploy.sh makes it"
  type        = string
}

variable "release" {
  description = "The commit the image was built from"
  type        = string
}

variable "site_url" {
  description = "The address the site already has, from its output `url`. Empty only the very first time"
  type        = string
}

variable "api_limits" {
  description = "Most requests a second, and at one moment. Above it API Gateway refuses, before anything costs money"
  type = object({
    players = object({ per_second = number, burst = number })
    admin   = object({ per_second = number, burst = number })
  })
}

variable "awake" {
  description = "False removes everything that costs money by the hour. Accounts, pages, Lambdas and the address stay"
  type        = bool
}

variable "mail_from" {
  description = "Address the game sends mail from. It must be confirmed in SES. Empty: no mail"
  type        = string
  default     = ""
}

variable "domain" {
  description = "A domain that infra/bootstrap has set up. Empty: players use the cloudfront.net address"
  type        = string
  default     = ""
}

variable "hosts" {
  description = "What stands in front of the domain. The first is the address of the site, the others lead to it"
  type        = list(string)
}

variable "backups" {
  description = "Keep 35 days of database history"
  type        = bool
}

variable "alerts" {
  description = "Send a message to the topic when no server is healthy. Who gets it is set on AWS, not here: this file is public"
  type        = bool
}

variable "cidr" {
  type    = string
  default = "10.20.0.0/16"
}

variable "servers" {
  description = "Fewest and most game servers, and the CPU use that adds one"
  type        = object({ min = number, max = number, cpu_percent = number })
}

variable "server_size" {
  type    = object({ cpu = number, memory = number })
  default = { cpu = 256, memory = 512 }
}

variable "settings" {
  description = "Settings of the game, see .env.example"
  type        = map(string)
  default     = {}
}

variable "developers_only" {
  description = "Let in only people with a pass from the real site, and whoever has the key"
  type        = bool
}

variable "valkey_limits" {
  description = "Ceiling on what live tables can cost"
  type        = object({ storage_gb = number, ecpu_per_second = number })
  default     = { storage_gb = 1, ecpu_per_second = 5000 }
}

variable "log_days" {
  type    = number
  default = 7
}
