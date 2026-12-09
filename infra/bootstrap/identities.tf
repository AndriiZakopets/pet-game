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

  # Read-only, for `tofu plan` of both environments (resource settings and IAM policies). Not
  # roles/viewer: it reads Firestore documents and logs, so any pull request job could read prod
  # room records (nicknames), the data ADR-0012 keeps even from agent-reader. These roles and the
  # custom role below read configuration only. If the first real plan (#141) lacks a permission,
  # add it to the custom role; never datastore.viewer, logging.viewer or roles/viewer.
  read_only_roles = [
    "roles/iam.securityReviewer",
    "roles/iam.roleViewer",
    "roles/browser",
    "roles/serviceusage.serviceUsageViewer",
    "roles/artifactregistry.reader",
    "roles/compute.viewer",
    "roles/dns.reader",
    "roles/firebase.managementServiceViewer",
    "roles/firebasehosting.viewer",
    "roles/run.viewer",
  ]

  plan_reader_permissions = [
    "datastore.databases.get",
    "datastore.databases.getMetadata",
    "datastore.indexes.get",
    "datastore.indexes.list",
    "storage.buckets.get",
    "storage.buckets.list",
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
    { for env in keys(local.projects) :
      "preview/${env}/planReader" => { env = env, role = google_project_iam_custom_role.plan_reader[env].id, member = google_service_account.deploy_preview.member }
    },
    # Previews read staging's manifest for the deployables they do not deploy (ADR-0007).
    { "preview/nonprod/roles/storage.objectViewer" = { env = "nonprod", role = "roles/storage.objectViewer", member = google_service_account.deploy_preview.member } },
  )
}

resource "google_project_iam_custom_role" "plan_reader" {
  for_each = local.projects

  project     = google_project.env[each.key].project_id
  role_id     = "planReader"
  title       = "Plan reader"
  description = "Configuration reads for tofu plan that no viewer role grants without data access."
  permissions = local.plan_reader_permissions

  depends_on = [google_project_service.env]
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
