# Cost guards that live in the bootstrap (ADR-0013 → Cost guards). The guard function itself
# (cost brake, Cloud Run spend caps, kill switch in SIMULATE_DEACTIVATION mode) is #143; it runs as
# the identity below and reads the `budget-alerts` topic (budgets.tf).

# --- CPU quota (ADR-0013, item 1: 4 vCPUs in prod, 2 in nonprod, in the region) ---------------
# The realtime VM is a t2d-standard-1, and T2D has its own CPU pool next to the general `CPUS`
# one, so both are capped. Quota IDs: runbook step 3 lists them before the first apply.
variable "cpu_quota_ids" {
  description = "Compute Engine regional CPU quota IDs to cap with cpu_quota."
  type        = list(string)
  default     = ["CPUS-per-project-region", "T2D-CPUS-per-project-region"]
}

locals {
  cpu_quota_preferences = {
    for pair in setproduct(keys(local.projects), var.cpu_quota_ids) : "${pair[0]}/${pair[1]}" => {
      env      = pair[0]
      quota_id = pair[1]
    }
  }
}

resource "google_cloud_quotas_quota_preference" "cpus" {
  for_each = local.cpu_quota_preferences

  parent        = "projects/${google_project.env[each.value.env].project_id}"
  name          = "compute_googleapis_com-${each.value.quota_id}_${var.region}"
  service       = "compute.googleapis.com"
  quota_id      = each.value.quota_id
  dimensions    = { region = var.region }
  justification = "Cost guard (ADR-0013): cap vCPUs well below the default."
  quota_config {
    preferred_value = var.cpu_quota[each.value.env]
  }
  # A cap far below the default is a decrease of more than 10 %.
  ignore_safety_checks = "QUOTA_DECREASE_PERCENTAGE_TOO_HIGH"

  depends_on = [google_project_service.env]
}

# --- The guard function's identity ------------------------------------------------------------

resource "google_service_account" "budget_guard" {
  project      = google_project.env["prod"].project_id
  account_id   = "budget-guard"
  display_name = "Guard function: cost brake and kill switch (#143)"

  depends_on = [google_project_service.env]
}

locals {
  # Project Billing Manager holds resourcemanager.projects.deleteBillingAssignment: unlinking
  # billing from the project, the narrowest predefined role that can (ADR-0013, item 5). #143
  # confirms in nonprod, with SIMULATE_DEACTIVATION, that no billing-account role is also needed.
  # Datastore user: the guard writes `ops/brake` in each project's Firestore.
  budget_guard_roles = ["roles/billing.projectManager", "roles/datastore.user"]

  budget_guard_grants = {
    for pair in setproduct(keys(local.projects), local.budget_guard_roles) : "${pair[0]}/${pair[1]}" => {
      env  = pair[0]
      role = pair[1]
    }
  }
}

resource "google_project_iam_member" "budget_guard" {
  for_each = local.budget_guard_grants

  project = google_project.env[each.value.env].project_id
  role    = each.value.role
  member  = google_service_account.budget_guard.member
}

resource "google_pubsub_topic_iam_member" "budget_guard_subscriber" {
  project = google_pubsub_topic.budget_alerts.project
  topic   = google_pubsub_topic.budget_alerts.name
  role    = "roles/pubsub.subscriber"
  member  = google_service_account.budget_guard.member
}
