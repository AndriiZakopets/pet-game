# The two projects under one billing account (ADR-0007 → Environments and projects).
locals {
  projects = {
    prod    = var.prod_project_id
    nonprod = var.nonprod_project_id
  }

  # Every API the environments use, enabled here so the deploy identities need no Service Usage
  # admin rights. MCP endpoints: agent.tf and runbook step 9.
  services = [
    "artifactregistry.googleapis.com",
    "billingbudgets.googleapis.com",
    "cloudbuild.googleapis.com",
    "cloudbilling.googleapis.com",
    "cloudquotas.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "clouderrorreporting.googleapis.com",
    "cloudfunctions.googleapis.com",
    "cloudtrace.googleapis.com",
    "compute.googleapis.com",
    "dns.googleapis.com",
    "eventarc.googleapis.com",
    "firebase.googleapis.com",
    "firebasehosting.googleapis.com",
    "firestore.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "iap.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "pubsub.googleapis.com",
    "run.googleapis.com",
    "serviceusage.googleapis.com",
    "storage.googleapis.com",
    "sts.googleapis.com",
  ]

  project_services = {
    for pair in setproduct(keys(local.projects), local.services) : "${pair[0]}/${pair[1]}" => {
      env     = pair[0]
      service = pair[1]
    }
  }
}

resource "google_project" "env" {
  provider = google.projects
  for_each = local.projects

  project_id      = each.value
  name            = "pet-game ${each.key}"
  billing_account = var.billing_account
  labels          = { app = "pet-game", env = each.key }

  # Hardening (ADR-0013): no default VPC with its open SSH/RDP rules; the realtime pool brings
  # its own network. Deleting a project needs a deliberate change of this policy first.
  auto_create_network = false
  deletion_policy     = "PREVENT"
}

resource "google_project_service" "env" {
  provider = google.projects
  for_each = local.project_services

  project            = google_project.env[each.value.env].project_id
  service            = each.value.service
  disable_on_destroy = false
}
