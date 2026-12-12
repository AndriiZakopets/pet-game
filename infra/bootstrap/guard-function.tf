# The guard function (ADR-0013 → Cost guards, items 3–5; #143): a Cloud Run function in prod that
# Eventarc calls with every message on `budget-alerts`. Source: apps/budget-guard (TypeScript run by
# Node's type stripping, no dependencies but the Functions Framework). It lives in the bootstrap,
# which only the owner applies, so a routine CI apply never changes the guard's code or settings. It
# is not a privilege boundary: `deploy-release` is an editor in prod, and once the switch is armed
# any prod editor can trip it by publishing a forged message to `budget-alerts` (runbook step 13).
#
# Kill switch: SIMULATE_DEACTIVATION stays on until the owner sets kill_switch_armed after the
# simulate test in nonprod (runbook → The guard function). Armed in terraform.tfvars since
# 2026-12-12, when that test passed (#143).

variable "kill_switch_armed" {
  description = "Arms the kill switch (SIMULATE_DEACTIVATION=false): at G it unlinks billing from both projects. Only after the simulate test."
  type        = bool
  default     = false
}

locals {
  guard_source_dir = "${path.module}/../../apps/budget-guard"
  # The files the function runs, at the paths its package.json names; tests stay out. Its `main`,
  # src/main.ts, registers the guard as a CloudEvent function (#143).
  guard_source_files = {
    "package.json"      = "deploy/package.json"
    "package-lock.json" = "deploy/package-lock.json"
    "src/main.ts"       = "src/main.ts"
    "src/index.ts"      = "src/index.ts"
    "src/core/guard.ts" = "src/core/guard.ts"
  }
}

data "archive_file" "guard_source" {
  type        = "zip"
  output_path = "${path.module}/.terraform/guard-source.zip"

  dynamic "source" {
    for_each = local.guard_source_files
    content {
      filename = source.key
      content  = file("${local.guard_source_dir}/${source.value}")
    }
  }
}

resource "google_storage_bucket" "guard_source" {
  project                     = google_project.env["prod"].project_id
  name                        = "${var.prod_project_id}-guard-source"
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = true

  # Only the deployed source matters: older archives go after a week.
  lifecycle_rule {
    condition {
      age = 7
    }
    action {
      type = "Delete"
    }
  }

  depends_on = [google_project_service.env]
}

resource "google_storage_bucket_object" "guard_source" {
  # A new name per content, so a source change redeploys the function.
  name   = "budget-guard-${data.archive_file.guard_source.output_sha256}.zip"
  bucket = google_storage_bucket.guard_source.name
  source = data.archive_file.guard_source.output_path
}

# --- Build identity: Cloud Build turns the source into the function's image ---------------------

resource "google_service_account" "guard_build" {
  project      = google_project.env["prod"].project_id
  account_id   = "guard-build"
  display_name = "Builds the guard function's image (#143)"

  depends_on = [google_project_service.env]
}

# Project-wide Artifact Registry writer: the build pushes to `gcf-artifacts`, a repository Google
# creates on the first deploy, so there is no repository here to scope the grant to.
resource "google_project_iam_member" "guard_build" {
  for_each = toset(["roles/logging.logWriter", "roles/artifactregistry.writer"])

  project = google_project.env["prod"].project_id
  role    = each.value
  member  = google_service_account.guard_build.member
}

# The deploy copies the source into Google's own bucket `gcf-v2-sources-<project number>-<region>`,
# which the build then reads; without object read there the build fails with "Access to bucket
# gcf-v2-sources-… denied" (first apply, 2026-12-12). Google creates that bucket during the deploy,
# so the grant is project-level, limited by an IAM condition to buckets with that prefix: the state
# bucket and every other bucket stay out of reach.
resource "google_project_iam_member" "guard_build_gcf_sources" {
  project = google_project.env["prod"].project_id
  role    = "roles/storage.objectViewer"
  member  = google_service_account.guard_build.member

  condition {
    title       = "gcf-v2-sources only"
    description = "Read the source copies Cloud Functions keeps for its builds (#143)."
    expression  = "resource.name.startsWith(\"projects/_/buckets/gcf-v2-sources-\")"
  }
}

resource "google_storage_bucket_iam_member" "guard_build_source" {
  bucket = google_storage_bucket.guard_source.name
  role   = "roles/storage.objectViewer"
  member = google_service_account.guard_build.member
}

# --- The function --------------------------------------------------------------------------

# Eventarc delivers each message as `budget-guard`, which must be allowed to receive events and to
# invoke the function's service.
resource "google_project_iam_member" "budget_guard_event_receiver" {
  project = google_project.env["prod"].project_id
  role    = "roles/eventarc.eventReceiver"
  member  = google_service_account.budget_guard.member
}

resource "google_cloudfunctions2_function" "budget_guard" {
  project     = google_project.env["prod"].project_id
  name        = "budget-guard"
  location    = var.region
  description = "Cost brake, Cloud Run spend caps and kill switch (ADR-0013)."

  build_config {
    runtime         = "nodejs24"
    entry_point     = "budgetGuard"
    service_account = google_service_account.guard_build.id
    source {
      storage_source {
        bucket = google_storage_bucket.guard_source.name
        object = google_storage_bucket_object.guard_source.name
      }
    }
  }

  service_config {
    # One message at a time is plenty: every budget sends a few updates a day.
    max_instance_count               = 1
    min_instance_count               = 0
    max_instance_request_concurrency = 1
    available_memory                 = "256M"
    timeout_seconds                  = 120
    ingress_settings                 = "ALLOW_INTERNAL_ONLY"
    service_account_email            = google_service_account.budget_guard.email
    environment_variables = {
      PROD_PROJECT          = google_project.env["prod"].project_id
      NONPROD_PROJECT       = google_project.env["nonprod"].project_id
      SIMULATE_DEACTIVATION = var.kill_switch_armed ? "false" : "true"
    }
  }

  event_trigger {
    trigger_region        = var.region
    event_type            = "google.cloud.pubsub.topic.v1.messagePublished"
    pubsub_topic          = google_pubsub_topic.budget_alerts.id
    retry_policy          = "RETRY_POLICY_RETRY"
    service_account_email = google_service_account.budget_guard.email
  }

  depends_on = [
    google_project_service.env,
    google_project_iam_member.guard_build,
    google_storage_bucket_iam_member.guard_build_source,
    google_project_iam_member.guard_build_gcf_sources,
    google_project_iam_member.budget_guard_event_receiver,
  ]
}

resource "google_cloud_run_v2_service_iam_member" "budget_guard_invoker" {
  project  = google_cloudfunctions2_function.budget_guard.project
  location = google_cloudfunctions2_function.budget_guard.location
  name     = google_cloudfunctions2_function.budget_guard.name
  role     = "roles/run.invoker"
  member   = google_service_account.budget_guard.member
}
