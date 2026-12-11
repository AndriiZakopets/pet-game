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
# The guard function runs only in prod, so nonprod's metric (and its "Cost guard actions" chart)
# counts supervisor events only. Severity: the entry's own, or the JSON line's field where the COS
# agent does not promote it (older than R117), so VM lines count either way.
resource "google_logging_metric" "cost_guard_events" {
  for_each = local.projects

  project     = google_project.env[each.key].project_id
  name        = "cost_guard_events"
  description = "Cost guard actions (ADR-0013 → Cost guards)."
  filter = join(" AND ", [
    "(severity=ERROR OR jsonPayload.severity=\"ERROR\")",
    "((resource.type=\"gce_instance\" AND log_id(\"cos_containers\") AND jsonPayload.component=\"realtime-supervisor\") OR (resource.type=\"cloud_run_revision\" AND jsonPayload.component=\"budget-guard\"))",
    "jsonPayload.message=~\"^(cost guard: |cost brake on|Cloud Run spend cap on|kill switch)\"",
  ])
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }

  depends_on = [google_project_service.env]
}

# The room servers' minute lines (`packages/room-server/src/metrics.ts`): a distribution metric per
# field, labels pool, build and game only (engineering.md → Observability). Standard-pool lines come
# from Cloud Run, realtime-pool lines from the VM through COS's logging agent (parsed JSON).
locals {
  room_server_fields = {
    rooms      = { field = "rooms", unit = "1", scale = 1, description = "Rooms of the game in the process at the minute's line." }
    players    = { field = "players", unit = "1", scale = 1, description = "Connected members of those rooms at the minute's line." }
    messages   = { field = "messages", unit = "1", scale = 1, description = "Control and game messages from members in the minute." }
    reconnects = { field = "reconnects", unit = "1", scale = 1, description = "Joins of a member whose connection dropped in the process, in the minute." }
    # Linear 0.1 ms buckets up to 10 ms, so the 2 ms budget is a bucket edge the chart can be read against.
    tick_p99 = { field = "tickP99Ms", unit = "ms", scale = 0, description = "p99 of the game's simulation tick durations in the minute (budget 2 ms, engineering.md)." }
  }
  room_server_metrics = { for pair in setproduct(keys(local.projects), keys(local.room_server_fields)) : "${pair[0]}/${pair[1]}" => {
    project = pair[0]
    name    = pair[1]
    spec    = local.room_server_fields[pair[1]]
  } }
}

resource "google_logging_metric" "room_server" {
  for_each = local.room_server_metrics

  project     = google_project.env[each.value.project].project_id
  name        = "room_server_${each.value.name}"
  description = each.value.spec.description
  # Only the room servers' own INFO lines: a browser error report (component web-client, ERROR) whose
  # message reads "room server metrics" never counts.
  filter = "jsonPayload.message=\"room server metrics\" AND (severity=INFO OR jsonPayload.severity=\"INFO\") AND jsonPayload.${each.value.spec.field}:* AND NOT jsonPayload.component=\"web-client\""
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "DISTRIBUTION"
    unit        = each.value.spec.unit
    dynamic "labels" {
      for_each = ["pool", "build", "game"]
      content {
        key        = labels.value
        value_type = "STRING"
      }
    }
  }
  value_extractor  = "EXTRACT(jsonPayload.${each.value.spec.field})"
  label_extractors = { for l in ["pool", "build", "game"] : l => "EXTRACT(jsonPayload.${l})" }
  bucket_options {
    dynamic "exponential_buckets" {
      for_each = each.value.spec.scale > 0 ? [each.value.spec.scale] : []
      content {
        num_finite_buckets = 24
        growth_factor      = 2
        scale              = exponential_buckets.value
      }
    }
    dynamic "linear_buckets" {
      for_each = each.value.spec.scale > 0 ? [] : [0.1]
      content {
        num_finite_buckets = 100
        width              = linear_buckets.value
        offset             = 0
      }
    }
  }

  depends_on = [google_project_service.env]
}

# Starts refused because the servers cannot take them: the dashboard's busy count (ADR-0013 →
# Signals). Today the realtime pool not answering in time; #51 adds the guard and capacity reasons.
resource "google_logging_metric" "lobby_busy" {
  for_each = local.projects

  project     = google_project.env[each.key].project_id
  name        = "lobby_busy"
  description = "Starts and rooms refused as busy, by pool and reason (ADR-0013 → Signals)."
  # The room servers' WARNING line with its reason; a forged browser error report never matches.
  filter = "jsonPayload.message=\"lobby busy\" AND (severity=WARNING OR jsonPayload.severity=\"WARNING\") AND jsonPayload.reason:* AND NOT jsonPayload.component=\"web-client\""
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    labels {
      key        = "pool"
      value_type = "STRING"
    }
    labels {
      key        = "reason"
      value_type = "STRING"
    }
  }
  label_extractors = { pool = "EXTRACT(jsonPayload.pool)", reason = "EXTRACT(jsonPayload.reason)" }

  depends_on = [google_project_service.env]
}

locals {
  hour = "3600s"
  # Room-server charts read the minute lines: the mean of a 5-minute window per process, summed.
  room_chart = {
    period  = "300s"
    plot    = "LINE"
    aligner = "ALIGN_MEAN"
    reducer = "REDUCE_SUM"
    groupBy = ["metric.label.pool", "metric.label.game"]
  }
  chart = { for k, v in {
    vm_uptime    = { title = "Realtime VM running time (s per hour; cap 80 h prod, 12 h nonprod a month)", filter = "metric.type=\"compute.googleapis.com/instance/uptime\" resource.type=\"gce_instance\"" }
    vm_egress    = { title = "Realtime VM bytes sent per hour (egress share 160 GiB prod, 20 GiB nonprod a month)", filter = "metric.type=\"compute.googleapis.com/instance/network/sent_bytes_count\" resource.type=\"gce_instance\"" }
    run_billable = { title = "Cloud Run billable instance time (s per hour)", filter = "metric.type=\"run.googleapis.com/container/billable_instance_time\" resource.type=\"cloud_run_revision\"" }
    run_requests = { title = "Cloud Run requests per hour", filter = "metric.type=\"run.googleapis.com/request_count\" resource.type=\"cloud_run_revision\"" }
    guard_events = { title = "Cost guard actions (guard function in prod only)", filter = "metric.type=\"logging.googleapis.com/user/cost_guard_events\"" }
    log_bytes    = { title = "Log bytes ingested per hour (free: 50 GiB a month)", filter = "metric.type=\"logging.googleapis.com/byte_count\"" }
    busy         = { title = "Busy: starts refused per hour, by reason", filter = "metric.type=\"logging.googleapis.com/user/lobby_busy\"", groupBy = ["metric.label.reason"] }
    rooms        = merge(local.room_chart, { title = "Rooms, by pool and game", filter = "metric.type=\"logging.googleapis.com/user/room_server_rooms\"" })
    players      = merge(local.room_chart, { title = "Players connected, by pool and game", filter = "metric.type=\"logging.googleapis.com/user/room_server_players\"" })
    messages     = merge(local.room_chart, { title = "Messages a minute from room members", filter = "metric.type=\"logging.googleapis.com/user/room_server_messages\"" })
    reconnects   = merge(local.room_chart, { title = "Reconnects a minute", filter = "metric.type=\"logging.googleapis.com/user/room_server_reconnects\"" })
    tick_p99     = merge(local.room_chart, { title = "Tick duration p99 (ms; budget 2 ms)", filter = "metric.type=\"logging.googleapis.com/user/room_server_tick_p99\"", aligner = "ALIGN_PERCENTILE_99", reducer = "REDUCE_MAX", groupBy = ["metric.label.game"] })
    } : k => {
    title = v.title
    xyChart = {
      dataSets = [{
        plotType = try(v.plot, "STACKED_BAR")
        timeSeriesQuery = {
          timeSeriesFilter = {
            filter = v.filter
            aggregation = {
              alignmentPeriod    = try(v.period, local.hour)
              perSeriesAligner   = try(v.aligner, "ALIGN_SUM")
              crossSeriesReducer = try(v.reducer, "REDUCE_SUM")
              groupByFields      = try(v.groupBy, [])
            }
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
      widgets = concat([local.dashboard_note], [for k in ["vm_uptime", "vm_egress", "run_billable", "run_requests", "guard_events", "busy", "rooms", "players", "tick_p99", "messages", "reconnects", "log_bytes"] : local.chart[k]])
    }
  })

  depends_on = [google_logging_metric.cost_guard_events, google_logging_metric.room_server, google_logging_metric.lobby_busy]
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
