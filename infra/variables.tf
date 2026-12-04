variable "team_id" {
  description = "Short team identifier, used to name the resources"
  type        = string
}

variable "zone" {
  description = "Scaleway zone"
  type        = string
  default     = "fr-par-1"
}

variable "admin_cidr" {
  description = "Public IPv4 of the admin PC, /32, allowed on SSH"
  type        = string
}

variable "ssh_public_key_path" {
  description = "Path to the team's SSH public key (.pub)"
  type        = string
}

variable "instance_type" {
  type    = string
  default = "DEV1-M"
}

variable "repo_url" {
  type    = string
  default = "https://github.com/lschvn/school-mediamtx-lol.git"
}

variable "repo_ref" {
  description = "Branch to deploy"
  type        = string
  default     = "main"
}

variable "riot_api_key" {
  description = "Riot API key (expires every 24 h)"
  type        = string
  sensitive   = true
}

variable "agent_token" {
  description = "Shared secret between the API and the PC agent"
  type        = string
  sensitive   = true
}
