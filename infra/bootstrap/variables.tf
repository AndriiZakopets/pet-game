variable "state_passphrase" {
  description = "Passphrase for OpenTofu state encryption (at least 16 characters). Set TF_VAR_state_passphrase; never commit it."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.state_passphrase) >= 16
    error_message = "The state passphrase must have at least 16 characters."
  }
}

variable "billing_account" {
  description = "Billing account ID (XXXXXX-XXXXXX-XXXXXX). Set TF_VAR_billing_account; not committed."
  type        = string

  validation {
    condition     = can(regex("^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$", var.billing_account))
    error_message = "The billing account ID has the form XXXXXX-XXXXXX-XXXXXX."
  }
}

variable "budget_currency" {
  description = "Currency of the billing account. Budgets must use it; the amounts below are in it."
  type        = string
  default     = "USD"
}

variable "prod_project_id" {
  description = "Project ID of …-prod (production, workload identity pool, release images, IaC state)."
  type        = string
}

variable "nonprod_project_id" {
  description = "Project ID of …-nonprod (staging and previews)."
  type        = string
}

variable "region" {
  description = "Region of every regional resource (VISION → Region)."
  type        = string
  default     = "europe-central2"
}

variable "github_repository" {
  description = "owner/name of the repository whose workflows may deploy."
  type        = string
  default     = "AndriiZakopets/pet-game"
}

variable "github_repository_id" {
  description = "Numeric GitHub repository ID (ADR-0007 → attribute condition)."
  type        = string
  default     = "1485001503"
}

variable "github_repository_owner_id" {
  description = "Numeric GitHub owner ID (ADR-0007 → attribute condition)."
  type        = string
  default     = "37348551"
}

variable "budgets" {
  description = "Budget amounts in budget_currency (ADR-0013 → Cost guards; recompute with its rule when C or GitHub spend changes)."
  type = object({
    infra_total       = number # G: the kill switch point, both projects
    prod              = number # brake point of prod
    nonprod           = number # brake point of nonprod
    prod_cloud_run    = number # Cloud Run spend cap in prod
    nonprod_cloud_run = number # Cloud Run spend cap in nonprod
  })
  default = {
    infra_total       = 10
    prod              = 7
    nonprod           = 1.5
    prod_cloud_run    = 1
    nonprod_cloud_run = 0.5
  }

  validation {
    condition     = var.budgets.prod + var.budgets.nonprod < var.budgets.infra_total
    error_message = "ADR-0013: the project budgets must sum to less than G (infra_total)."
  }
}

variable "cpu_quota" {
  description = "Regional vCPU quota per project (ADR-0013 → Caps in code and IaC)."
  type        = object({ prod = number, nonprod = number })
  default     = { prod = 4, nonprod = 2 }
}

variable "agent_google_account" {
  description = "Email of the dedicated agent Google account (ADR-0012) that may impersonate agent-reader. Empty means no impersonation grant."
  type        = string
  # The owner's agent account, created and granted in runbook step 10 (2026-12-10).
  default = "snailz839bot@gmail.com"
}
