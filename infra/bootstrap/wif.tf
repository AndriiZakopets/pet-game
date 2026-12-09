# Workload identity federation for GitHub Actions (ADR-0007, ADR-0008): keyless, in prod.
resource "google_iam_workload_identity_pool" "github" {
  project                   = google_project.env["prod"].project_id
  workload_identity_pool_id = "github"
  display_name              = "GitHub Actions"

  depends_on = [google_project_service.env]
}

locals {
  release_workflow_ref = "${var.github_repository}/.github/workflows/release.yml@refs/heads/main"

  # ADR-0007 → Attribute mapping: `release` only for release.yml on main; `preview` for pull
  # request events; everything else `none` (and impersonates nothing).
  deploy_role_cel = join(" ", [
    "assertion.job_workflow_ref == '${local.release_workflow_ref}' ? 'release' :",
    "assertion.event_name == 'pull_request' ? 'preview' : 'none'",
  ])
}

resource "google_iam_workload_identity_pool_provider" "github_actions" {
  project                            = google_project.env["prod"].project_id
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github-actions"
  display_name                       = "github-actions"

  attribute_condition = "assertion.repository_id == '${var.github_repository_id}' && assertion.repository_owner_id == '${var.github_repository_owner_id}'"

  attribute_mapping = {
    "google.subject"         = "assertion.sub"
    "attribute.ref"          = "assertion.ref"
    "attribute.event_name"   = "assertion.event_name"
    "attribute.workflow_ref" = "assertion.job_workflow_ref"
    "attribute.deploy_role"  = local.deploy_role_cel
  }

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

locals {
  wif_principal_set = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.deploy_role"
}
