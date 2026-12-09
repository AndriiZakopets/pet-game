# Web hosting (ADR-0007, ADR-0013 → Domain): Firebase on the project and its default Hosting site,
# with the environment's custom domain. Releases, preview channels and the security headers
# (apps/web/firebase.json) are deployed by the pipelines (#141). The owner adds the DNS records
# that `required_dns_updates` lists at Cloudflare (docs/runbooks/infra-bootstrap.md).
terraform {
  required_providers {
    # Firebase resources exist only in the beta provider.
    google-beta = { source = "hashicorp/google-beta" }
  }
}

variable "project_id" {
  type = string
}

variable "custom_domain" {
  description = "Hostname served by the site's live channel, for example `staging.game.snailz3.com`."
  type        = string
}

resource "google_firebase_project" "this" {
  provider = google-beta

  project = var.project_id
}

resource "google_firebase_hosting_site" "default" {
  provider = google-beta

  project = google_firebase_project.this.project
  site_id = var.project_id
}

resource "google_firebase_hosting_custom_domain" "web" {
  provider = google-beta

  project       = google_firebase_project.this.project
  site_id       = google_firebase_hosting_site.default.site_id
  custom_domain = var.custom_domain

  # The records live at Cloudflare (owner action); do not block the apply on them.
  wait_dns_verification = false
}

output "site" {
  value = {
    site_id     = google_firebase_hosting_site.default.site_id
    default_url = google_firebase_hosting_site.default.default_url
  }
}

output "required_dns_updates" {
  description = "Records the owner adds at Cloudflare for the custom domain."
  value       = google_firebase_hosting_custom_domain.web.required_dns_updates
}
