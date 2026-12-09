# Release storage of one project (ADR-0007): a versioned bucket `<project>-releases` for the
# release manifests and web release archives, and one Artifact Registry Docker repository.
terraform {
  required_providers {
    google = { source = "hashicorp/google" }
  }
}

variable "project_id" {
  type = string
}

variable "location" {
  type = string
}

variable "repository_id" {
  description = "Artifact Registry repository: `releases` in prod, `previews` in nonprod."
  type        = string
}

variable "image_cleanup" {
  description = "keep_recent: keep this many newest versions of each image (release images, kept for rollback); delete_after_days: delete every version older than this (preview images)."
  type = object({
    keep_recent       = optional(number)
    delete_after_days = optional(number)
  })

  validation {
    condition     = (var.image_cleanup.keep_recent == null) != (var.image_cleanup.delete_after_days == null)
    error_message = "Set exactly one of keep_recent and delete_after_days."
  }
}

variable "manifest_history" {
  description = "Replaced generations kept per manifest (rollback reads the previous generation)."
  type        = number
  default     = 50
}

resource "google_storage_bucket" "releases" {
  project                     = var.project_id
  name                        = "${var.project_id}-releases"
  location                    = var.location
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false

  # Manifest writes use --if-generation-match; history is the object's generations (ADR-0007).
  versioning {
    enabled = true
  }

  lifecycle_rule {
    condition {
      num_newer_versions = var.manifest_history
      with_state         = "ARCHIVED"
    }
    action {
      type = "Delete"
    }
  }
}

resource "google_artifact_registry_repository" "images" {
  project       = var.project_id
  location      = var.location
  repository_id = var.repository_id
  format        = "DOCKER"
  description   = "Room server images (ADR-0007 → Build once, promote)"

  cleanup_policy_dry_run = false

  dynamic "cleanup_policies" {
    for_each = var.image_cleanup.keep_recent == null ? [] : [1]
    content {
      id     = "keep-recent"
      action = "KEEP"
      most_recent_versions {
        keep_count = var.image_cleanup.keep_recent
      }
    }
  }

  # With keep_recent, everything older than 30 days that is not among the newest is deleted
  # (KEEP wins over DELETE).
  dynamic "cleanup_policies" {
    for_each = var.image_cleanup.keep_recent == null ? [] : [1]
    content {
      id     = "delete-old"
      action = "DELETE"
      condition {
        older_than = "2592000s"
      }
    }
  }

  dynamic "cleanup_policies" {
    for_each = var.image_cleanup.delete_after_days == null ? [] : [1]
    content {
      id     = "delete-expired"
      action = "DELETE"
      condition {
        older_than = "${var.image_cleanup.delete_after_days * 86400}s"
      }
    }
  }
}

output "bucket" {
  value = google_storage_bucket.releases.name
}

output "repository" {
  value = {
    id       = google_artifact_registry_repository.images.id
    name     = google_artifact_registry_repository.images.name
    location = google_artifact_registry_repository.images.location
    project  = google_artifact_registry_repository.images.project
    url      = "${var.location}-docker.pkg.dev/${var.project_id}/${var.repository_id}"
  }
}
