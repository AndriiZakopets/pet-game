# Plan of the bootstrap against mocked providers: no credentials, no cloud calls (CI and
# `sh infra/check.sh`). It checks the values ADR-0007, ADR-0012 and ADR-0013 fix.

# Computed values that provider-side validation reads need a realistic shape.
mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      email  = "mock@test.iam.gserviceaccount.com"
      member = "serviceAccount:mock@test.iam.gserviceaccount.com"
      name   = "projects/test/serviceAccounts/mock@test.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_iam_workload_identity_pool" {
    defaults = {
      name = "projects/123456789012/locations/global/workloadIdentityPools/github"
    }
  }
  mock_resource "google_project_iam_custom_role" {
    defaults = {
      id = "projects/test/roles/planReader"
    }
  }
  mock_resource "google_pubsub_topic" {
    defaults = {
      id = "projects/test-prod/topics/budget-alerts"
    }
  }
}

mock_provider "google" {
  alias = "projects"

  mock_resource "google_project" {
    defaults = {
      number = "123456789012"
    }
  }
  # The billing account is read through this alias: at plan time the default provider's quota
  # project (prod) does not exist yet. Only this mock gives the id the budgets assert below.
  mock_data "google_billing_account" {
    defaults = {
      id = "billingAccounts/000000-AAAAAA-111111"
    }
  }
}

variables {
  state_passphrase   = "test-passphrase-not-a-secret"
  billing_account    = "000000-AAAAAA-111111"
  prod_project_id    = "test-prod"
  nonprod_project_id = "test-nonprod"
}

run "projects_and_state" {
  command = plan

  assert {
    condition     = length(google_project.env) == 2 && alltrue([for p in google_project.env : p.auto_create_network == false && p.deletion_policy == "PREVENT"])
    error_message = "Two projects, no default network, deletion prevented."
  }

  assert {
    condition     = google_storage_bucket.state.name == "test-prod-tofu-state" && google_storage_bucket.state.versioning[0].enabled && google_storage_bucket.state.public_access_prevention == "enforced"
    error_message = "State bucket: <prod>-tofu-state, versioned, never public."
  }
}

run "budgets_match_adr_0013" {
  command = plan

  assert {
    condition     = toset(keys(google_billing_budget.budget)) == toset(["infra-total", "prod", "nonprod", "prod-cloud-run", "nonprod-cloud-run"])
    error_message = "The five budgets of ADR-0013."
  }

  assert {
    condition = (
      google_billing_budget.budget["infra-total"].amount[0].specified_amount[0].units == "10" &&
      google_billing_budget.budget["prod"].amount[0].specified_amount[0].units == "7" &&
      google_billing_budget.budget["nonprod"].amount[0].specified_amount[0].units == "1" &&
      google_billing_budget.budget["nonprod"].amount[0].specified_amount[0].nanos == 500000000 &&
      google_billing_budget.budget["prod-cloud-run"].amount[0].specified_amount[0].units == "1" &&
      google_billing_budget.budget["nonprod-cloud-run"].amount[0].specified_amount[0].units == null &&
      google_billing_budget.budget["nonprod-cloud-run"].amount[0].specified_amount[0].nanos == 500000000
    )
    error_message = "Amounts: G $10, prod $7, nonprod $1.50, Cloud Run $1 / $0.50."
  }

  assert {
    condition = (
      length(google_billing_budget.budget["infra-total"].threshold_rules) == 4 &&
      contains([for r in google_billing_budget.budget["infra-total"].threshold_rules : "${r.threshold_percent}/${r.spend_basis}"], "1/FORECASTED_SPEND") &&
      alltrue([for k in ["prod", "nonprod"] : join(",", [for r in google_billing_budget.budget[k].threshold_rules : r.threshold_percent]) == "0.5,0.9,1"])
    )
    error_message = "Thresholds 50/90/100 % actual, plus 100 % forecast on infra-total."
  }

  assert {
    condition     = alltrue([for b in google_billing_budget.budget : b.all_updates_rule[0].disable_default_iam_recipients == false])
    error_message = "Budget emails reach the billing account's admins (the owner)."
  }

  assert {
    condition     = google_billing_budget.budget["prod-cloud-run"].budget_filter[0].services == tolist(["services/152E-C115-5142"])
    error_message = "Spend-cap budgets filter on Cloud Run."
  }

  assert {
    condition     = alltrue([for b in google_billing_budget.budget : b.billing_account == "billingAccounts/000000-AAAAAA-111111"])
    error_message = "Budgets use the billing account read through google.projects (no quota project needed at plan time)."
  }

  assert {
    condition     = google_pubsub_topic.budget_alerts.name == "budget-alerts"
    error_message = "Topic budget-alerts."
  }
}

run "project_budgets_must_stay_under_g" {
  command = plan

  variables {
    budgets = {
      infra_total       = 8
      prod              = 7
      nonprod           = 1.5
      prod_cloud_run    = 1
      nonprod_cloud_run = 0.5
    }
  }

  expect_failures = [var.budgets]
}

run "cpu_quota" {
  command = plan

  assert {
    condition = alltrue([
      for k, q in google_cloud_quotas_quota_preference.cpus :
      tonumber(q.quota_config[0].preferred_value) == (startswith(k, "prod/") ? 4 : 2) && q.dimensions.region == "europe-central2"
    ]) && length(google_cloud_quotas_quota_preference.cpus) == 4
    error_message = "4 vCPUs in prod, 2 in nonprod, general and T2D pools, in europe-central2."
  }
}

run "workload_identity" {
  command = plan

  assert {
    condition     = google_iam_workload_identity_pool.github.workload_identity_pool_id == "github" && google_iam_workload_identity_pool_provider.github_actions.workload_identity_pool_provider_id == "github-actions"
    error_message = "Pool github, provider github-actions."
  }

  assert {
    condition     = google_iam_workload_identity_pool_provider.github_actions.attribute_condition == "assertion.repository_id == '1485001503' && assertion.repository_owner_id == '37348551'"
    error_message = "Only this repository, by numeric IDs."
  }

  assert {
    condition     = strcontains(google_iam_workload_identity_pool_provider.github_actions.attribute_mapping["attribute.deploy_role"], "assertion.job_workflow_ref == 'AndriiZakopets/pet-game/.github/workflows/release.yml@refs/heads/main' ? 'release'")
    error_message = "deploy_role release only for release.yml on main."
  }
}

run "least_privilege" {
  command = plan

  assert {
    condition     = length([for k in keys(google_project_iam_member.grants) : k if startswith(k, "preview/") && can(regex("roles/(editor|owner|.*[aA]dmin)$", k)) && !endswith(k, "firebasehosting.admin")]) == 0
    error_message = "deploy-preview gets no admin or editor role (Hosting channels aside)."
  }

  assert {
    condition     = !contains(keys(google_project_iam_member.grants), "preview/prod/roles/run.developer")
    error_message = "deploy-preview deploys nothing in prod."
  }

  assert {
    condition     = !contains(keys(google_project_iam_member.agent_reader), "prod/roles/datastore.viewer") && contains(keys(google_project_iam_member.agent_reader), "nonprod/roles/datastore.viewer")
    error_message = "agent-reader reads room records (nicknames) only in nonprod."
  }

  assert {
    condition     = length([for k in keys(google_project_iam_member.agent_reader) : k if can(regex("roles/(viewer|editor|owner|secretmanager.*|.*[aA]dmin)$", k))]) == 0
    error_message = "agent-reader never gets viewer, Secret Manager or admin roles."
  }

  assert {
    condition     = length(google_service_account_iam_member.agent_impersonation) == 2 && alltrue([for m in google_service_account_iam_member.agent_impersonation : m.member == "user:snailz839bot@gmail.com" && m.role == "roles/iam.serviceAccountTokenCreator"])
    error_message = "By default only the owner's agent account (runbook step 10) may impersonate the two agent-reader accounts."
  }

  # Every role deploy-preview holds, by project. Prod gets only the plan roles: an allow-list, so a
  # role that reads data (roles/viewer, roles/iam.securityReviewer, datastore.viewer, logging.*)
  # cannot slip in under another name.
  assert {
    condition = toset([for k in keys(google_project_iam_member.grants) : trimprefix(k, "preview/prod/") if startswith(k, "preview/prod/")]) == toset([
      "planReader",
      "roles/browser",
      "roles/compute.viewer",
      "roles/dns.reader",
      "roles/firebasehosting.viewer",
      "roles/iam.roleViewer",
      "roles/run.viewer",
    ])
    error_message = "deploy-preview in prod: exactly the configuration-reading plan roles (prod room records hold nicknames)."
  }

  assert {
    condition = toset([for k in keys(google_project_iam_member.grants) : trimprefix(k, "preview/nonprod/") if startswith(k, "preview/nonprod/")]) == toset([
      "planReader",
      "roles/browser",
      "roles/compute.viewer",
      "roles/dns.reader",
      "roles/firebasehosting.viewer",
      "roles/iam.roleViewer",
      "roles/run.viewer",
      "roles/artifactregistry.writer",
      "roles/datastore.user",
      "roles/firebasehosting.admin",
      "roles/run.developer",
      "roles/storage.objectViewer",
    ])
    error_message = "deploy-preview in nonprod: the plan roles plus the preview deploy roles, nothing else."
  }

  assert {
    condition = toset(google_project_iam_custom_role.plan_reader["prod"].permissions) == toset([
      "artifactregistry.repositories.get",
      "artifactregistry.repositories.getIamPolicy",
      "artifactregistry.repositories.list",
      "datastore.databases.get",
      "datastore.databases.getMetadata",
      "datastore.schemas.get",
      "datastore.schemas.list",
      "dns.managedZones.getIamPolicy",
      "iam.serviceAccounts.get",
      "iam.serviceAccounts.getIamPolicy",
      "iam.serviceAccounts.list",
      "storage.buckets.get",
      "storage.buckets.getIamPolicy",
      "storage.buckets.list",
    ])
    error_message = "The plan reader holds exactly these configuration reads."
  }

  assert {
    condition     = length([for perm in google_project_iam_custom_role.plan_reader["prod"].permissions : perm if can(regex("^(datastore[.]entities|logging[.]|storage[.]objects|secretmanager[.]|firebasedatabase[.])", perm))]) == 0
    error_message = "The plan reader never reads documents, logs, objects or secrets."
  }

  assert {
    condition     = length(google_iam_deny_policy.mcp_read_only) == 0
    error_message = "No deny policy by default: it needs Deny Admin on an organization."
  }

  assert {
    condition     = toset(keys(google_project_iam_member.budget_guard)) == toset(["prod/roles/billing.projectManager", "prod/roles/datastore.user", "nonprod/roles/billing.projectManager", "nonprod/roles/datastore.user"])
    error_message = "The guard may unlink billing and write ops/ documents, nothing more."
  }
}

run "agent_account_gets_impersonation" {
  command = plan

  variables {
    agent_google_account = "agent@example.com"
  }

  assert {
    condition     = length(google_service_account_iam_member.agent_impersonation) == 2 && alltrue([for m in google_service_account_iam_member.agent_impersonation : m.role == "roles/iam.serviceAccountTokenCreator" && m.member == "user:agent@example.com"])
    error_message = "The agent account may impersonate both agent-reader accounts."
  }
}

run "no_agent_account_no_grant" {
  command = plan

  variables {
    agent_google_account = ""
  }

  assert {
    condition     = length(google_service_account_iam_member.agent_impersonation) == 0
    error_message = "An empty agent account grants no impersonation."
  }
}

run "mcp_deny_policy_with_an_organization" {
  command = plan

  variables {
    mcp_deny_policy = true
  }

  assert {
    condition     = length(google_iam_deny_policy.mcp_read_only) == 2 && alltrue([for p in google_iam_deny_policy.mcp_read_only : p.rules[0].deny_rule[0].denied_permissions == tolist(["mcp.googleapis.com/tools.call"]) && p.rules[0].deny_rule[0].denial_condition[0].expression == "api.getAttribute('mcp.googleapis.com/tool.isReadOnly', false) == false"])
    error_message = "Google's deny recipe for non-read-only MCP tools, in both projects."
  }
}

run "observability" {
  command = plan

  variables {
    prod_uptime_checks = true
  }

  assert {
    condition     = alltrue([for b in google_logging_project_bucket_config.default : b.bucket_id == "_Default" && b.retention_days == 30]) && length(google_logging_project_bucket_config.default) == 2
    error_message = "_Default keeps logs 30 days in both projects."
  }

  assert {
    condition     = alltrue([for e in google_logging_project_exclusion.cloud_run_requests : strcontains(e.filter, "log_id(\"run.googleapis.com/requests\")") && strcontains(e.filter, "httpRequest.status<500") && strcontains(e.filter, "NOT (httpRequest.requestUrl=~\"/ws([?]|$)\" AND httpRequest.status!=101)")]) && length(google_logging_project_exclusion.cloud_run_requests) == 2
    error_message = "Cloud Run request logs are dropped except status >= 500 and failed WebSocket upgrades."
  }

  assert {
    condition     = toset(keys(google_monitoring_uptime_check_config.prod)) == toset(["web", "health"]) && google_monitoring_uptime_check_config.prod["health"].monitored_resource[0].labels.host == "room-standard-123456789012.europe-central2.run.app" && google_monitoring_uptime_check_config.prod["health"].http_check[0].path == "/health" && google_monitoring_uptime_check_config.prod["web"].monitored_resource[0].labels.host == "game.snailz3.com" && alltrue([for c in google_monitoring_uptime_check_config.prod : toset(c.selected_regions) == toset(["EUROPE", "USA", "ASIA_PACIFIC"])])
    error_message = "Uptime checks on the prod site and the standard pool's /health, never the VM, from 3 regions."
  }

  assert {
    condition     = alltrue([for m in google_logging_metric.cost_guard_events : strcontains(m.filter, "(resource.type=\"gce_instance\" AND log_id(\"cos_containers\") AND jsonPayload.component=\"realtime-supervisor\")") && strcontains(m.filter, "(resource.type=\"cloud_run_revision\" AND jsonPayload.component=\"budget-guard\")") && strcontains(m.filter, "(severity=ERROR OR jsonPayload.severity=\"ERROR\")") && strcontains(m.filter, "jsonPayload.message=~\"^(cost guard: |cost brake on|Cloud Run spend cap on|kill switch)\"")]) && length(google_logging_metric.cost_guard_events) == 2
    error_message = "The guard metric matches the supervisor's parsed VM log lines (cos_containers on gce_instance) and the guard function's Cloud Run lines, ERRORs that start a guard action only."
  }

  assert {
    condition     = length(google_monitoring_alert_policy.uptime) == 2
    error_message = "Two alert metric references in total (ADR-0013 allows 3; tick p99 is dashboard only)."
  }

  assert {
    condition     = length(google_monitoring_notification_channel.owner_email) == 0 && alltrue([for p in google_monitoring_alert_policy.uptime : length(p.notification_channels) == 0])
    error_message = "Without alert_email no channel is created and the address is never committed."
  }

  assert {
    condition     = length(google_monitoring_dashboard.cost) == 2 && alltrue([for d in google_monitoring_dashboard.cost : strcontains(d.dashboard_json, "compute.googleapis.com/instance/uptime") && strcontains(d.dashboard_json, "run.googleapis.com/container/billable_instance_time") && strcontains(d.dashboard_json, "logging.googleapis.com/user/cost_guard_events")])
    error_message = "A cost dashboard per project with VM time, Cloud Run billable time and guard actions."
  }

  assert {
    condition = length(google_logging_metric.room_server) == 10 && alltrue([for k, m in google_logging_metric.room_server :
      startswith(m.filter, "jsonPayload.message=\"room server metrics\" AND (severity=INFO OR jsonPayload.severity=\"INFO\")")
      && strcontains(m.filter, "NOT jsonPayload.component=\"web-client\"")
      && m.metric_descriptor[0].value_type == "DISTRIBUTION"
      && toset([for l in m.metric_descriptor[0].labels : l.key]) == toset(["pool", "build", "game"])
      && toset(keys(m.label_extractors)) == toset(["pool", "build", "game"])
    ]) && toset([for m in google_logging_metric.room_server : m.name]) == toset(["room_server_rooms", "room_server_players", "room_server_messages", "room_server_reconnects", "room_server_tick_p99"]) && google_logging_metric.room_server["prod/tick_p99"].value_extractor == "EXTRACT(jsonPayload.tickP99Ms)" && google_logging_metric.room_server["prod/tick_p99"].bucket_options[0].linear_buckets[0].width == 0.1 && google_logging_metric.room_server["prod/tick_p99"].bucket_options[0].linear_buckets[0].num_finite_buckets == 100 && length(google_logging_metric.room_server["prod/tick_p99"].bucket_options[0].exponential_buckets) == 0 && length(google_logging_metric.room_server["prod/rooms"].bucket_options[0].exponential_buckets) == 1
    error_message = "A distribution metric per field of the room servers' minute line, in both projects, labelled pool, build and game only."
  }

  assert {
    condition     = length(google_logging_metric.lobby_busy) == 2 && alltrue([for m in google_logging_metric.lobby_busy : m.filter == "jsonPayload.message=\"lobby busy\" AND (severity=WARNING OR jsonPayload.severity=\"WARNING\") AND jsonPayload.reason:* AND NOT jsonPayload.component=\"web-client\"" && toset(keys(m.label_extractors)) == toset(["pool", "reason"])])
    error_message = "The busy count: a counter of the room servers' \"lobby busy\" WARNING lines by pool and reason; a browser error report (web-client, ERROR) posted with that message never matches."
  }

  assert {
    condition     = alltrue([for d in google_monitoring_dashboard.cost : strcontains(d.dashboard_json, "logging.googleapis.com/user/lobby_busy") && strcontains(d.dashboard_json, "logging.googleapis.com/user/room_server_tick_p99") && strcontains(d.dashboard_json, "ALIGN_PERCENTILE_99") && strcontains(d.dashboard_json, "logging.googleapis.com/user/room_server_rooms")])
    error_message = "The dashboard charts the busy count, rooms and the tick p99 (O3)."
  }
}

run "uptime_checks_off_by_default" {
  command = plan

  variables {
    alert_email = "owner@example.com"
  }

  assert {
    condition     = length(google_monitoring_uptime_check_config.prod) == 0 && length(google_monitoring_alert_policy.uptime) == 0 && length(google_monitoring_notification_channel.owner_email) == 0
    error_message = "Until prod_uptime_checks is set (after prod's first release) there are no uptime checks, alerts or email channel."
  }
}

run "alert_email_given" {
  command = plan

  variables {
    alert_email        = "owner@example.com"
    prod_uptime_checks = true
  }

  assert {
    condition     = length(google_monitoring_notification_channel.owner_email) == 1 && google_monitoring_notification_channel.owner_email[0].type == "email"
    error_message = "With alert_email the uptime alerts email it."
  }
}

run "guard_function" {
  command = plan

  # terraform.tfvars arms the switch (#143); this run checks the unarmed default.
  variables {
    kill_switch_armed = false
  }

  assert {
    condition     = google_cloudfunctions2_function.budget_guard.project == "test-prod" && google_cloudfunctions2_function.budget_guard.event_trigger[0].event_type == "google.cloud.pubsub.topic.v1.messagePublished" && google_cloudfunctions2_function.budget_guard.event_trigger[0].pubsub_topic == "projects/test-prod/topics/budget-alerts"
    error_message = "The guard function runs in prod on every budget-alerts message."
  }

  assert {
    condition     = google_cloudfunctions2_function.budget_guard.service_config[0].service_account_email == "mock@test.iam.gserviceaccount.com" && google_cloudfunctions2_function.budget_guard.event_trigger[0].service_account_email == "mock@test.iam.gserviceaccount.com"
    error_message = "The guard function runs and receives its events as budget-guard."
  }

  assert {
    condition     = google_cloudfunctions2_function.budget_guard.service_config[0].max_instance_count == 1 && google_cloudfunctions2_function.budget_guard.service_config[0].ingress_settings == "ALLOW_INTERNAL_ONLY"
    error_message = "One instance at most, reachable only from inside Google Cloud."
  }

  assert {
    condition     = google_cloudfunctions2_function.budget_guard.service_config[0].environment_variables["SIMULATE_DEACTIVATION"] == "true" && google_cloudfunctions2_function.budget_guard.service_config[0].environment_variables["PROD_PROJECT"] == "test-prod" && google_cloudfunctions2_function.budget_guard.service_config[0].environment_variables["NONPROD_PROJECT"] == "test-nonprod"
    error_message = "Unarmed, the kill switch simulates."
  }

  assert {
    condition     = alltrue([for f in ["package.json", "package-lock.json", "src/main.ts", "src/index.ts", "src/core/guard.ts"] : contains(keys(local.guard_source_files), f)]) && length(local.guard_source_files) == 5
    error_message = "The source archive holds the function's package.json and sources, no tests."
  }

  assert {
    condition     = jsondecode(file("${local.guard_source_dir}/${local.guard_source_files["package.json"]}")).main == "src/main.ts" && contains(keys(local.guard_source_files), "src/main.ts")
    error_message = "The archived package.json starts the function at src/main.ts, which registers it as a CloudEvent function (#143)."
  }

  assert {
    condition     = alltrue([for s in ["cloudfunctions.googleapis.com", "cloudbuild.googleapis.com", "eventarc.googleapis.com"] : contains(local.services, s)])
    error_message = "The function's APIs are enabled."
  }

  assert {
    condition     = toset(keys(google_project_iam_member.guard_build)) == toset(["roles/logging.logWriter", "roles/artifactregistry.writer"])
    error_message = "The build identity writes build logs and the image, nothing more."
  }

  assert {
    condition     = google_project_iam_member.guard_build_gcf_sources.project == "test-prod" && google_project_iam_member.guard_build_gcf_sources.role == "roles/storage.objectViewer" && google_project_iam_member.guard_build_gcf_sources.condition[0].expression == "resource.name.startsWith(\"projects/_/buckets/gcf-v2-sources-\")"
    error_message = "The build identity reads only Cloud Functions' gcf-v2-sources buckets in prod, never the state bucket."
  }

  assert {
    condition     = google_project_iam_member.budget_guard_event_receiver.project == "test-prod" && google_project_iam_member.budget_guard_event_receiver.role == "roles/eventarc.eventReceiver" && google_project_iam_member.budget_guard_event_receiver.member == "serviceAccount:mock@test.iam.gserviceaccount.com"
    error_message = "budget-guard receives Eventarc events in prod only."
  }

  assert {
    condition     = google_cloud_run_v2_service_iam_member.budget_guard_invoker.role == "roles/run.invoker" && google_cloud_run_v2_service_iam_member.budget_guard_invoker.name == "budget-guard" && google_cloud_run_v2_service_iam_member.budget_guard_invoker.member == "serviceAccount:mock@test.iam.gserviceaccount.com"
    error_message = "budget-guard may invoke only its own function's service."
  }
}

run "kill_switch_armed" {
  command = plan

  variables {
    kill_switch_armed = true
  }

  assert {
    condition     = google_cloudfunctions2_function.budget_guard.service_config[0].environment_variables["SIMULATE_DEACTIVATION"] == "false"
    error_message = "Arming the kill switch turns simulation off."
  }
}
