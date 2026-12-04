variable "equipe" {
  description = "Team identifier, used in every resource name"
  type        = string
}

variable "version_k8s" {
  description = "Kubernetes version available on Kapsule (scw k8s version list)"
  type        = string
}

variable "region" {
  type    = string
  default = "fr-par"
}

variable "zone" {
  type    = string
  default = "fr-par-1"
}
