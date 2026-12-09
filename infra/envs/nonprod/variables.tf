variable "state_passphrase" {
  description = "Passphrase for OpenTofu state encryption (TF_VAR_state_passphrase; CI secret TOFU_STATE_PASSPHRASE)."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.state_passphrase) >= 16
    error_message = "The state passphrase must have at least 16 characters."
  }
}

variable "project_id" {
  type = string
}

variable "prod_project_id" {
  description = "Holds the state bucket and the release images."
  type        = string
}

variable "region" {
  type    = string
  default = "europe-central2"
}

variable "zone" {
  type    = string
  default = "europe-central2-a"
}
