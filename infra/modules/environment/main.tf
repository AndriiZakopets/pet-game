# One environment project (ADR-0007, ADR-0011): everything in infra/envs/{nonprod,prod} except the
# few lines that differ, which are inputs. Projects, APIs, deploy and agent identities come from
# infra/bootstrap.
terraform {
  required_providers {
    google = { source = "hashicorp/google" }
  }
}

variable "env" {
  description = "`nonprod` or `prod`."
  type        = string

  validation {
    condition     = contains(["nonprod", "prod"], var.env)
    error_message = "env is nonprod or prod."
  }
}

variable "project_id" {
  type = string
}

variable "region" {
  type = string
}

variable "zone" {
  description = "Zone of the realtime VM."
  type        = string
}

variable "parent_domain" {
  description = "Domain the environments live under (ADR-0011 → Hostnames)."
  type        = string
  default     = "game.snailz3.com"
}

variable "web_domain" {
  description = "Hostname of the web shell on this environment's site (Cloudflare record, owner action)."
  type        = string
}

variable "lineages" {
  description = "Lineages whose manifests this project's realtime VM follows (ADR-0007 → Releases)."
  type        = list(string)
}

variable "image_repository" {
  description = "This project's Artifact Registry repository: id and cleanup (see modules/releases)."
  type = object({
    id = string
    cleanup = object({
      keep_recent       = optional(number)
      delete_after_days = optional(number)
    })
  })
}

variable "release_repository" {
  description = "The prod `releases` repository that both projects pull release images from (ADR-0007 → Build once, promote). Null in prod, where it is this project's own."
  type = object({
    project  = string
    location = string
    name     = string
  })
  default = null
}

variable "database_delete_protection" {
  type = bool
}

locals {
  subdomain         = "${var.env}.${var.parent_domain}"
  rt_hostname       = "rt.${local.subdomain}"
  deploy_preview    = "serviceAccount:deploy-preview@${var.project_id}.iam.gserviceaccount.com" # nonprod only
  agent_reader      = "serviceAccount:agent-reader@${var.project_id}.iam.gserviceaccount.com"
  own_repository    = { project = module.releases.repository.project, location = module.releases.repository.location, name = var.image_repository.id }
  pull_repositories = var.release_repository == null ? [local.own_repository] : [local.own_repository, var.release_repository]
  # ADR-0013 → Cost guards, item 1: each VM-hour cap costs less than the project's budget, and the
  # egress shares leave the account's 200 GiB free Standard tier 20 GiB of slack.
  cost_caps = {
    prod    = { vm_hours = 80, egress_gib = 160 }
    nonprod = { vm_hours = 12, egress_gib = 20 }
  }
}

data "google_project" "this" {
  project_id = var.project_id
}

module "room_store" {
  source            = "../room-store"
  project_id        = var.project_id
  location          = var.region
  delete_protection = var.database_delete_protection
}

module "releases" {
  source        = "../releases"
  project_id    = var.project_id
  location      = var.region
  repository_id = var.image_repository.id
  image_cleanup = var.image_repository.cleanup
}

module "dns_zone" {
  source     = "../dns-zone"
  project_id = var.project_id
  name       = "${var.env}-game"
  dns_name   = "${local.subdomain}."
}

module "web_hosting" {
  source        = "../web-hosting"
  project_id    = var.project_id
  custom_domain = var.web_domain
}

module "standard_pool" {
  source     = "../standard-pool"
  project_id = var.project_id
  region     = var.region
  # Previews deploy tagged revisions in nonprod (ADR-0007 → Per-PR previews); releases deploy as
  # deploy-release, which administers both projects (infra/bootstrap).
  deployers = var.env == "nonprod" ? [local.deploy_preview] : []
}

module "realtime_pool" {
  source             = "../realtime-pool"
  project_id         = var.project_id
  region             = var.region
  zone               = var.zone
  hostname           = local.rt_hostname
  dns_zone_name      = module.dns_zone.zone.name
  manifest_bucket    = module.releases.bucket
  manifests          = [for l in var.lineages : "manifests/${l}.json"]
  image_repositories = local.pull_repositories
  starters           = [module.standard_pool.service_account_member]
  # The site's hosts; each lineage's own web URL (a preview's channel) comes from its manifest.
  allowed_origins = ["https://${var.web_domain}", "https://${var.project_id}.web.app", "https://${var.project_id}.firebaseapp.com"]
  previews        = var.env == "nonprod"
  vm_hour_cap     = local.cost_caps[var.env].vm_hours
  egress_cap_gib  = local.cost_caps[var.env].egress_gib
}

# --- Grants on this environment's resources -----------------------------------------------

# The standard pool reads its lineage's manifest every 30 s (drain by pull).
resource "google_storage_bucket_iam_member" "standard_manifests" {
  bucket = module.releases.bucket
  role   = "roles/storage.objectViewer"
  member = module.standard_pool.service_account_member
}

# Cloud Run pulls images as the project's Cloud Run service agent; release images are in prod.
resource "google_artifact_registry_repository_iam_member" "cloud_run_release_images" {
  count = var.release_repository == null ? 0 : 1

  project    = var.release_repository.project
  location   = var.release_repository.location
  repository = var.release_repository.name
  role       = "roles/artifactregistry.reader"
  member     = "serviceAccount:service-${data.google_project.this.number}@serverless-robot-prod.iam.gserviceaccount.com"
}

# Previews write only their own manifests, `manifests/pr-<n>.json` (ADR-0007 → Who writes).
resource "google_storage_bucket_iam_member" "preview_manifests" {
  count = var.env == "nonprod" ? 1 : 0

  bucket = module.releases.bucket
  role   = "roles/storage.objectAdmin"
  member = local.deploy_preview

  condition {
    title      = "pr-manifests-only"
    expression = "resource.name.startsWith(\"projects/_/buckets/${module.releases.bucket}/objects/manifests/pr-\")"
  }
}

# agent-reader (ADR-0012): every release object in nonprod; only the production manifest in prod.
resource "google_storage_bucket_iam_member" "agent_reader" {
  bucket = module.releases.bucket
  role   = "roles/storage.objectViewer"
  member = local.agent_reader

  dynamic "condition" {
    for_each = var.env == "prod" ? [1] : []
    content {
      title      = "production-manifest-only"
      expression = "resource.name == \"projects/_/buckets/${module.releases.bucket}/objects/manifests/production.json\""
    }
  }
}

output "project_number" {
  value = data.google_project.this.number
}

output "standard_pool_url" {
  description = "Main URL of room-standard; tag URLs are https://b-<build>---room-standard-<project number>.<region>.run.app."
  value       = module.standard_pool.service.uri
}

output "realtime_hostname" {
  value = local.rt_hostname
}

output "dns_zone" {
  description = "The owner delegates the subdomain at Cloudflare with NS records for these name servers."
  value       = module.dns_zone.zone
}

output "web" {
  value = {
    site                 = module.web_hosting.site
    domain               = var.web_domain
    required_dns_updates = module.web_hosting.required_dns_updates
  }
}

output "releases" {
  value = {
    bucket     = module.releases.bucket
    repository = module.releases.repository.url
  }
}
