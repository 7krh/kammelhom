terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.75" }
  }
}

variable "name" { type = string }
variable "image" { type = string }
variable "servers" { type = object({ min = number, max = number, cpu_percent = number }) }
variable "server_size" { type = object({ cpu = number, memory = number }) }
variable "valkey_limits" { type = object({ storage_gb = number, ecpu_per_second = number }) }
variable "settings" { type = map(string) }
variable "secrets" {
  description = "Setting name to the address of its secret"
  type        = map(string)
}
variable "network" {
  type = object({
    vpc            = string
    public         = list(string)
    private        = list(string)
    balancer_group = string
    servers_group  = string
    valkey_group   = string
  })
}
variable "roles" { type = object({ start = string, game = string }) }
variable "cluster" { type = string }
variable "log_group" { type = string }
variable "alerts_topics" {
  description = "Where to say that the site is down. Empty: no alerts"
  type        = list(string)
}
