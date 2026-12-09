# IaC state bucket in prod (ADR-0007). Versioned, private, encrypted client-side by OpenTofu.
resource "google_storage_bucket" "state" {
  project                     = google_project.env["prod"].project_id
  name                        = "${var.prod_project_id}-tofu-state"
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false

  versioning {
    enabled = true
  }

  # Keep the last 30 replaced versions of each state file (a few KB each).
  lifecycle_rule {
    condition {
      num_newer_versions = 30
      with_state         = "ARCHIVED"
    }
    action {
      type = "Delete"
    }
  }

  depends_on = [google_project_service.env]
}
