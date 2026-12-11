# Bootstrap (ADR-0007 → IaC, ADR-0013 → Cost guards, ADR-0012 → agent-reader): applied once by the
# owner with the owner's own Google login, by hand (docs/runbooks/infra-bootstrap.md). CI never
# applies this root; agents never apply anything.
terraform {
  required_version = "~> 1.13.0"

  required_providers {
    # Zips the guard function's source (guard-function.tf).
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
  }

  # State lives in the bucket this root creates. The first apply runs on a local backend
  # (backend_override.tf, git-ignored) and is then migrated here (runbook steps 5 and 7).
  backend "gcs" {
    bucket = "${var.prod_project_id}-tofu-state"
    prefix = "bootstrap"
  }

  # State and plan files are encrypted client-side (ADR-0007: state encryption). The passphrase is
  # the owner's (password manager) and the CI secret TOFU_STATE_PASSPHRASE; never committed.
  encryption {
    key_provider "pbkdf2" "passphrase" {
      passphrase = var.state_passphrase
    }
    method "aes_gcm" "default" {
      keys = key_provider.pbkdf2.passphrase
    }
    state {
      method   = method.aes_gcm.default
      enforced = true
    }
    plan {
      method   = method.aes_gcm.default
      enforced = true
    }
  }
}

# Creates the projects, enables their APIs and reads the billing account at plan time: no quota
# project exists yet.
provider "google" {
  alias  = "projects"
  region = var.region
}

# Everything else: with the owner's user login, APIs such as Billing Budgets, Cloud Quotas and IAM
# deny policies (if mcp_deny_policy) need a quota project; prod is it (created by the alias above first).
provider "google" {
  region                = var.region
  user_project_override = true
  billing_project       = var.prod_project_id
}
