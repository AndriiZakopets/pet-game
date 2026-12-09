# Read-only Google Cloud access for local agents (ADR-0012 → Identities). Agents use a dedicated
# Google account that can only impersonate these service accounts. Never granted: roles/viewer,
# Secret Manager, IAM changes, the state bucket, image writes, VM start/stop, impersonation of
# deploy-*. Bucket-level reads are granted by each environment (infra/envs/*).

locals {
  agent_reader_roles = {
    nonprod = [
      "roles/mcp.toolUser",
      "roles/logging.viewer",
      "roles/monitoring.viewer",
      "roles/cloudtrace.user",
      "roles/errorreporting.viewer",
      "roles/run.viewer",
      "roles/compute.viewer",
      "roles/datastore.viewer",
    ]
    # Prod: the same without room records (nicknames are personal data).
    prod = [
      "roles/mcp.toolUser",
      "roles/logging.viewer",
      "roles/monitoring.viewer",
      "roles/cloudtrace.user",
      "roles/errorreporting.viewer",
      "roles/run.viewer",
      "roles/compute.viewer",
    ]
  }

  agent_reader_grants = merge([
    for env, roles in local.agent_reader_roles : {
      for role in roles : "${env}/${role}" => { env = env, role = role }
    }
  ]...)

  # Google-managed remote MCP servers (ADR-0012 → MCP servers). Their APIs are enabled in
  # projects.tf; runbook step 9 checks whether the MCP endpoint needs a separate switch.
  mcp_services = [
    "clouderrorreporting.googleapis.com",
    "cloudtrace.googleapis.com",
    "compute.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "run.googleapis.com",
  ]
}

resource "google_service_account" "agent_reader" {
  for_each = local.projects

  project      = google_project.env[each.key].project_id
  account_id   = "agent-reader"
  display_name = "Local agents: read-only (ADR-0012)"

  depends_on = [google_project_service.env]
}

resource "google_project_iam_member" "agent_reader" {
  for_each = local.agent_reader_grants

  project = google_project.env[each.value.env].project_id
  role    = each.value.role
  member  = google_service_account.agent_reader[each.value.env].member
}

resource "google_service_account_iam_member" "agent_impersonation" {
  for_each = var.agent_google_account == "" ? {} : local.projects

  service_account_id = google_service_account.agent_reader[each.key].name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "user:${var.agent_google_account}"
}

# Google's recipe: deny every MCP tool call that is not read-only, for everyone, in both projects
# (https://docs.cloud.google.com/mcp/prevent-read-write-tool-use). Off by default: creating a deny
# policy needs iam.denypolicies.create, which Project Owner lacks and whose role (Deny Admin) can be
# granted only on an organization (https://docs.cloud.google.com/iam/docs/roles-overview,
# https://docs.cloud.google.com/iam/docs/roles-permissions/iam → Deny Admin), and these projects
# have none (owner, 2026-12-10: accepted; #157 records it in ADR-0012). Without it, agent-reader
# still has no write access to any project resource: an MCP tool runs with the caller's
# permissions, so a write tool fails on the service's own IAM check. The one exception is Trace's
# own configuration: roles/cloudtrace.user (ADR-0012; Google has no read-only Trace role) can
# create and delete Trace tasks and trace scopes, which hold no room or player data.
# Turn it on (mcp_deny_policy = true) if the projects ever move under an organization.
variable "mcp_deny_policy" {
  description = "Create the IAM deny policy on non-read-only MCP tools (needs Deny Admin on an organization)."
  type        = bool
  default     = false
}

resource "google_iam_deny_policy" "mcp_read_only" {
  for_each = var.mcp_deny_policy ? local.projects : {}

  parent       = urlencode("cloudresourcemanager.googleapis.com/projects/${google_project.env[each.key].project_id}")
  name         = "mcp-read-only"
  display_name = "Deny read-write MCP tools"

  rules {
    description = "Deny read-write tools"
    deny_rule {
      denied_principals  = ["principalSet://goog/public:all"]
      denied_permissions = ["mcp.googleapis.com/tools.call"]
      denial_condition {
        title      = "Not read-only"
        expression = "api.getAttribute('mcp.googleapis.com/tool.isReadOnly', false) == false"
      }
    }
  }

  depends_on = [google_project_service.env]
}

output "agent_reader_service_accounts" {
  description = "Service accounts the agent Google account impersonates (.mcp.json, gcloud --impersonate-service-account)."
  value       = { for env, sa in google_service_account.agent_reader : env => sa.email }
}

output "mcp_services" {
  description = "Services whose remote MCP endpoints agents use."
  value       = local.mcp_services
}
