# Budgets and alerts (ADR-0013 → Cost guards, items 2 and 4). Email goes to the billing account's
# admins and users (the owner); every update also goes to the Pub/Sub topic `budget-alerts`, which
# the guard function (#143) reads for the cost brake, the Cloud Run spend caps and the kill switch.

# Read through the provider without a quota project: this data source is read at plan time, before
# the prod project (the default provider's billing_project) exists.
data "google_billing_account" "this" {
  provider        = google.projects
  billing_account = var.billing_account
}

resource "google_pubsub_topic" "budget_alerts" {
  project = google_project.env["prod"].project_id
  name    = "budget-alerts"

  message_retention_duration = "86400s"

  depends_on = [google_project_service.env]
}

locals {
  # Cloud Run's service ID in the Cloud Billing catalog.
  cloud_run_billing_service = "services/152E-C115-5142"

  project_numbers = { for env, p in google_project.env : env => "projects/${p.number}" }

  budget_definitions = {
    infra-total = {
      amount     = var.budgets.infra_total
      projects   = values(local.project_numbers)
      services   = null
      thresholds = [{ percent = 0.5, basis = "CURRENT_SPEND" }, { percent = 0.9, basis = "CURRENT_SPEND" }, { percent = 1.0, basis = "CURRENT_SPEND" }, { percent = 1.0, basis = "FORECASTED_SPEND" }]
    }
    prod = {
      amount     = var.budgets.prod
      projects   = [local.project_numbers["prod"]]
      services   = null
      thresholds = local.actual_thresholds
    }
    nonprod = {
      amount     = var.budgets.nonprod
      projects   = [local.project_numbers["nonprod"]]
      services   = null
      thresholds = local.actual_thresholds
    }
    prod-cloud-run = {
      amount     = var.budgets.prod_cloud_run
      projects   = [local.project_numbers["prod"]]
      services   = [local.cloud_run_billing_service]
      thresholds = local.actual_thresholds
    }
    nonprod-cloud-run = {
      amount     = var.budgets.nonprod_cloud_run
      projects   = [local.project_numbers["nonprod"]]
      services   = [local.cloud_run_billing_service]
      thresholds = local.actual_thresholds
    }
  }

  actual_thresholds = [for p in [0.5, 0.9, 1.0] : { percent = p, basis = "CURRENT_SPEND" }]
}

resource "google_billing_budget" "budget" {
  for_each = local.budget_definitions

  billing_account = data.google_billing_account.this.id
  display_name    = each.key

  budget_filter {
    projects = each.value.projects
    services = each.value.services
    # Monthly, with credits (free tiers are not credits) counted as Google defaults.
    calendar_period = "MONTH"
  }

  amount {
    specified_amount {
      currency_code = var.budget_currency
      # The API drops a zero `units` (e.g. $0.50), so sending "0" plans a change on every run.
      units = floor(each.value.amount) == 0 ? null : tostring(floor(each.value.amount))
      nanos = floor((each.value.amount - floor(each.value.amount)) * 1000000000)
    }
  }

  dynamic "threshold_rules" {
    for_each = each.value.thresholds
    content {
      threshold_percent = threshold_rules.value.percent
      spend_basis       = threshold_rules.value.basis
    }
  }

  all_updates_rule {
    pubsub_topic                   = google_pubsub_topic.budget_alerts.id
    schema_version                 = "1.0"
    disable_default_iam_recipients = false
  }

  depends_on = [google_project_service.env]
}
