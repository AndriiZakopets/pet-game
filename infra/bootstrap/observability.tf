# Observability that lives in the bootstrap (ADR-0013 → Observability; #143): log exclusion and
# retention, a log-based metric for the cost guards, a cost dashboard per project, and the uptime
# checks with their email alerts in prod. These change rarely, and keeping them out of the
# CI-applied environments means pull-request plans (deploy-preview) need no logging or monitoring
# reads.

variable "alert_email" {
  description = "Where uptime alerts go (owner's answer 2026-12-07: email only when the site or /health is down). Passed at apply time (TF_VAR_alert_email), never committed; empty: the alerts exist but notify nobody."
  type        = string
  default     = ""
  sensitive   = true
}

variable "prod_uptime_checks" {
  description = "Create prod's uptime checks and their alert policies. Off until prod has had its first release: before that the site and the standard pool are not there, so the alerts would only report that. Turn on with TF_VAR_prod_uptime_checks=true (runbook step 4)."
  type        = bool
  default     = false
}

# --- Logs ---------------------------------------------------------------------------------------

# 30 days on `_Default` (ADR-0013: the free default, set here so it stays so).
resource "google_logging_project_bucket_config" "default" {
  for_each = local.projects

  project        = google_project.env[each.key].project_id
  location       = "global"
  bucket_id      = "_Default"
  retention_days = 30

  depends_on = [google_project_service.env]
}

locals {
  # Cloud Run request logs carry client IPs and are the largest automatic volume: keep only server
  # errors and failed WebSocket upgrades (a socket that opened logs 101 when it closes).
  cloud_run_request_exclusion = join(" AND ", [
    "resource.type=\"cloud_run_revision\"",
    "log_id(\"run.googleapis.com/requests\")",
    "httpRequest.status<500",
    # The socket path exactly (`/ws`, then a query or the end), not any URL containing "/ws".
    "NOT (httpRequest.requestUrl=~\"/ws([?]|$)\" AND httpRequest.status!=101)",
  ])
}

resource "google_logging_project_exclusion" "cloud_run_requests" {
  for_each = local.projects

  project     = google_project.env[each.key].project_id
  name        = "cloud-run-requests"
  description = "Cloud Run request logs except status >= 500 and failed WebSocket upgrades (ADR-0013)."
  filter      = local.cloud_run_request_exclusion

  depends_on = [google_project_service.env]
}

# --- Metrics ------------------------------------------------------------------------------------

# Every action of a cost guard: the supervisor's caps and brake, the guard function's brake, spend
# cap and kill switch (each logs one ERROR when it starts acting). The supervisor's lines come from
# the VM through COS's logging agent (log `cos_containers` on `gce_instance`, JSON parsed into
# jsonPayload, realtime-pool module); the guard function's from Cloud Run (`cloud_run_revision`).
resource "google_logging_metric" "cost_guard_events" {
  for_each = local.projects

  project     = google_project.env[each.key].project_id
  name        = "cost_guard_events"
  description = "Cost guard actions (ADR-0013 → Cost guards)."
  filter = join(" AND ", [
    "severity=ERROR",
    "((resource.type=\"gce_instance\" AND log_id(\"cos_containers\") AND jsonPayload.component=\"realtime-supervisor\") OR (resource.type=\"cloud_run_revision\" AND jsonPayload.component=\"budget-guard\"))",
    "jsonPayload.message=~\"^(cost guard: |cost brake on|Cloud Run spend cap on|kill switch)\"",
  ])
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }

  depends_on = [google_project_service.env]
}

locals {
  hour = "3600s"
  chart = { for k, v in {
    vm_uptime    = { title = "Realtime VM running time (s per hour; cap 80 h prod, 12 h nonprod a month)", filter = "metric.type=\"compute.googleapis.com/instance/uptime\" resource.type=\"gce_instance\"" }
    vm_egress    = { title = "Realtime VM bytes sent per hour (egress share 160 GiB prod, 20 GiB nonprod a month)", filter = "metric.type=\"compute.googleapis.com/instance/network/sent_bytes_count\" resource.type=\"gce_instance\"" }
    run_billable = { title = "Cloud Run billable instance time (s per hour)", filter = "metric.type=\"run.googleapis.com/container/billable_instance_time\" resource.type=\"cloud_run_revision\"" }
    run_requests = { title = "Cloud Run requests per hour", filter = "metric.type=\"run.googleapis.com/request_count\" resource.type=\"cloud_run_revision\"" }
    guard_events = { title = "Cost guard actions", filter = "metric.type=\"logging.googleapis.com/user/cost_guard_events\"" }
    log_bytes    = { title = "Log bytes ingested per hour (free: 50 GiB a month)", filter = "metric.type=\"logging.googleapis.com/byte_count\"" }
    } : k => {
    title = v.title
    xyChart = {
      dataSets = [{
        plotType = "STACKED_BAR"
        timeSeriesQuery = {
          timeSeriesFilter = {
            filter      = v.filter
            aggregation = { alignmentPeriod = local.hour, perSeriesAligner = "ALIGN_SUM", crossSeriesReducer = "REDUCE_SUM" }
          }
        }
      }]
    }
  } }

  dashboard_note = {
    title = "Monthly counters"
    text = {
      format  = "MARKDOWN"
      content = "The guards' monthly totals are Firestore documents: `ops/vm-hours-<yyyy-mm>` (hours, idle boots counted twice), `ops/egress-<yyyy-mm>` (bytes), and the flags `ops/brake` and `ops/cloud-run-cap` (docs/runbooks/release-and-rollback.md → Realtime VM). Spend per budget: the billing account's Budgets page."
    }
  }
}

resource "google_monitoring_dashboard" "cost" {
  for_each = local.projects

  project = google_project.env[each.key].project_id
  dashboard_json = jsonencode({
    displayName = "Cost and guards (${each.key})"
    gridLayout = {
      columns = 2
      widgets = concat([local.dashboard_note], [for k in ["vm_uptime", "vm_egress", "run_billable", "run_requests", "guard_events", "log_bytes"] : local.chart[k]])
    }
  })

  depends_on = [google_logging_metric.cost_guard_events]
}

# --- Uptime checks and alerts (prod only: 2 alert metric references of ADR-0013's 3) -------------

locals {
  uptime_targets = { for k, v in {
    web = {
      host = "game.snailz3.com"
      path = "/"
    }
    # The standard pool's deterministic URL: the service always answers here, whichever revision
    # takes traffic.
    health = {
      host = "room-standard-${google_project.env["prod"].number}.${var.region}.run.app"
      path = "/health"
    }
  } : k => v if var.prod_uptime_checks }
}

resource "google_monitoring_uptime_check_config" "prod" {
  for_each = local.uptime_targets

  project      = google_project.env["prod"].project_id
  display_name = "prod ${each.key}"
  timeout      = "10s"
  period       = "300s"
  # Three regions, the fewest Google allows: 2 checks x 3 regions x 12 an hour ≈ 53,000 runs a month.
  selected_regions = ["EUROPE", "USA", "ASIA_PACIFIC"]

  http_check {
    path         = each.value.path
    port         = 443
    use_ssl      = true
    validate_ssl = true
    accepted_response_status_codes {
      status_class = "STATUS_CLASS_2XX"
    }
  }

  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = google_project.env["prod"].project_id
      host       = each.value.host
    }
  }

  depends_on = [google_project_service.env]
}

resource "google_monitoring_notification_channel" "owner_email" {
  count = var.prod_uptime_checks && var.alert_email != "" ? 1 : 0

  project      = google_project.env["prod"].project_id
  display_name = "Owner email"
  type         = "email"
  labels = {
    email_address = var.alert_email
  }
}

resource "google_monitoring_alert_policy" "uptime" {
  for_each = google_monitoring_uptime_check_config.prod

  project      = google_project.env["prod"].project_id
  display_name = "prod ${each.key} is down"
  combiner     = "OR"

  conditions {
    display_name = "prod ${each.key} fails from more than one region"
    condition_threshold {
      filter          = "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND resource.type=\"uptime_url\" AND metric.label.\"check_id\"=\"${each.value.uptime_check_id}\""
      duration        = "600s"
      comparison      = "COMPARISON_GT"
      threshold_value = 1
      aggregations {
        alignment_period     = "1200s"
        per_series_aligner   = "ALIGN_NEXT_OLDER"
        cross_series_reducer = "REDUCE_COUNT_FALSE"
        group_by_fields      = ["resource.label.*"]
      }
      trigger {
        count = 1
      }
    }
  }

  notification_channels = google_monitoring_notification_channel.owner_email[*].id

  documentation {
    mime_type = "text/markdown"
    content   = "${each.value.display_name}: ${each.key == "web" ? "the site" : "the standard pool's /health"} fails its uptime check. Runbook: docs/runbooks/release-and-rollback.md."
  }
}
