# Environment root: nonprod. Applied only by CI (release.yml as deploy-release, #141); pull requests
# run a read-only plan as deploy-preview. Agents never apply. Checks: infra/README.md.
terraform {
  required_version = "~> 1.13.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
    google-beta = {
      source  = "hashicorp/google-beta"
      version = "~> 8.12"
    }
  }

  backend "gcs" {
    bucket = "${var.prod_project_id}-tofu-state"
    prefix = "envs/nonprod"
  }

  # Same scheme as infra/bootstrap: the passphrase is TF_VAR_state_passphrase (CI secret).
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

provider "google" {
  project = var.project_id
  region  = var.region
}

provider "google-beta" {
  project = var.project_id
  region  = var.region
}
