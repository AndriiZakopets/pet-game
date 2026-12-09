# Standard pool (ADR-0007 → Standard pool): the Cloud Run service `room-standard` and its runtime
# service account. OpenTofu owns the service; the pipelines (#141) own its revisions and traffic:
# every `gcloud run deploy --no-traffic --tag b-<build>` sets the revision settings below
# explicitly, so the template here is only the first revision's, and later changes to it are
# ignored. That keeps `tofu apply` from creating a revision or moving traffic under live rooms
# (live-compatibility.md).
terraform {
  required_providers {
    google = { source = "hashicorp/google" }
  }
}

variable "project_id" {
  type = string
}

variable "region" {
  type = string
}

variable "max_service_instances" {
  description = "Service-wide instance cap (ADR-0013 → Caps: service --max 5)."
  type        = number
  default     = 5
}

variable "deployers" {
  description = "Members that deploy revisions running as the runtime service account (actAs)."
  type        = list(string)
  default     = []
}

resource "google_service_account" "runtime" {
  project      = var.project_id
  account_id   = "room-standard"
  display_name = "Cloud Run room-standard (standard pool) runtime"
}

# Per-workload identity (ADR-0013 → Hardening): room records and guard documents, logs, metrics,
# traces, error reports. Manifest reads and the VM start are granted on those resources.
resource "google_project_iam_member" "runtime" {
  for_each = toset([
    "roles/cloudtrace.agent",
    "roles/datastore.user",
    "roles/errorreporting.writer",
    "roles/logging.logWriter",
    "roles/monitoring.metricWriter",
  ])

  project = var.project_id
  role    = each.value
  member  = google_service_account.runtime.member
}

resource "google_service_account_iam_member" "deployers" {
  for_each = toset(var.deployers)

  service_account_id = google_service_account.runtime.name
  role               = "roles/iam.serviceAccountUser"
  member             = each.value
}

resource "google_cloud_run_v2_service" "room_standard" {
  project             = var.project_id
  name                = "room-standard"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = true

  # The API and rooms are public; abuse protection is in the app (ADR-0013 → Abuse protection).
  invoker_iam_disabled = true

  scaling {
    max_instance_count = var.max_service_instances
  }

  # First revision only (see the header): the settings of ADR-0007 → Standard pool.
  template {
    service_account                  = google_service_account.runtime.email
    timeout                          = "3600s"
    max_instance_request_concurrency = 1000
    session_affinity                 = true

    scaling {
      min_instance_count = 0
      max_instance_count = 1 # per revision (ADR-0007)
    }

    containers {
      # Placeholder until the first release deploys the room server.
      image = "us-docker.pkg.dev/cloudrun/container/hello"

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle = true # request-based billing
      }

      # The room server listens on 127.0.0.1 unless HOST is set (#138 review).
      env {
        name  = "HOST"
        value = "0.0.0.0"
      }
    }
  }

  lifecycle {
    ignore_changes = [template, traffic, client, client_version, labels]
  }
}

output "service_account" {
  value = google_service_account.runtime.email
}

output "service_account_member" {
  value = google_service_account.runtime.member
}

output "service" {
  value = {
    name = google_cloud_run_v2_service.room_standard.name
    uri  = google_cloud_run_v2_service.room_standard.uri
  }
}
