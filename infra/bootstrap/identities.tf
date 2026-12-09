# Service accounts made by the bootstrap. Resource-level grants (a bucket, a repository, the
# runtime service accounts) live in the environments, next to the resources they name.

# --- Deploy identities (ADR-0007 → Workload identity federation) -------------------------------

resource "google_service_account" "deploy_release" {
  project      = google_project.env["prod"].project_id
  account_id   = "deploy-release"
  display_name = "release.yml on main: deploys and tofu apply in both projects"

  depends_on = [google_project_service.env]
}

resource "google_service_account" "deploy_preview" {
  project      = google_project.env["nonprod"].project_id
  account_id   = "deploy-preview"
  display_name = "Pull requests: preview deploys in nonprod, read-only tofu plan"

  depends_on = [google_project_service.env]
}

resource "google_service_account_iam_member" "deploy_release_wif" {
  service_account_id = google_service_account.deploy_release.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "${local.wif_principal_set}/release"
}

resource "google_service_account_iam_member" "deploy_preview_wif" {
  service_account_id = google_service_account.deploy_preview.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "${local.wif_principal_set}/preview"
}

locals {
  # `tofu apply` of infra/envs/* manages these kinds of resources and their IAM. Editor alone cannot
  # set IAM policies, create custom roles or administer Firebase.
  deploy_release_roles = [
    "roles/editor",
    "roles/artifactregistry.admin",
    "roles/compute.admin",
    "roles/datastore.owner",
    "roles/dns.admin",
    "roles/firebase.admin",
    "roles/iam.roleAdmin",
    "roles/iam.serviceAccountAdmin",
    "roles/resourcemanager.projectIamAdmin",
    "roles/run.admin",
    "roles/storage.admin",
  ]

  # Preview deploys in nonprod (tagged Cloud Run revisions, Hosting channels, preview images, PR
  # lineage documents); `pr-*` manifests are granted on the bucket by infra/envs/nonprod.
  deploy_preview_nonprod_roles = [
    "roles/artifactregistry.writer",
    "roles/datastore.user",
    "roles/firebasehosting.admin",
    "roles/run.developer",
  ]

  # Read-only, for `tofu plan` of both environments (IAM policies included).
  read_only_roles = [
    "roles/viewer",
    "roles/iam.securityReviewer",
  ]

  project_role_grants = merge(
    { for pair in setproduct(keys(local.projects), local.deploy_release_roles) :
      "release/${pair[0]}/${pair[1]}" => { env = pair[0], role = pair[1], member = google_service_account.deploy_release.member }
    },
    { for role in local.deploy_preview_nonprod_roles :
      "preview/nonprod/${role}" => { env = "nonprod", role = role, member = google_service_account.deploy_preview.member }
    },
    { for pair in setproduct(keys(local.projects), local.read_only_roles) :
      "preview/${pair[0]}/${pair[1]}" => { env = pair[0], role = pair[1], member = google_service_account.deploy_preview.member }
    },
  )
}

resource "google_project_iam_member" "grants" {
  for_each = local.project_role_grants

  project = google_project.env[each.value.env].project_id
  role    = each.value.role
  member  = each.value.member
}

resource "google_storage_bucket_iam_member" "state_release" {
  bucket = google_storage_bucket.state.name
  role   = "roles/storage.objectAdmin"
  member = google_service_account.deploy_release.member
}

# Plans on pull requests read the state; they run with -lock=false, so no write access is needed.
resource "google_storage_bucket_iam_member" "state_preview" {
  bucket = google_storage_bucket.state.name
  role   = "roles/storage.objectViewer"
  member = google_service_account.deploy_preview.member
}
