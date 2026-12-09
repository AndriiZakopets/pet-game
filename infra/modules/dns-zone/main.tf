# One delegated Cloud DNS zone per environment (ADR-0007 → TLS, ADR-0011 → hostnames), holding only
# the realtime VM's `rt.` A record, which the VM upserts at boot. The owner adds the NS records at
# Cloudflare (docs/runbooks/infra-bootstrap.md).
terraform {
  required_providers {
    google = { source = "hashicorp/google" }
  }
}

variable "project_id" {
  type = string
}

variable "name" {
  description = "Managed zone name, for example `nonprod-game`."
  type        = string
}

variable "dns_name" {
  description = "Zone's domain with the trailing dot, for example `nonprod.game.snailz3.com.`."
  type        = string

  validation {
    condition     = endswith(var.dns_name, ".")
    error_message = "dns_name ends with a dot."
  }
}

resource "google_dns_managed_zone" "zone" {
  project       = var.project_id
  name          = var.name
  dns_name      = var.dns_name
  description   = "Realtime VM hostname (rt.), upserted by the VM at boot"
  visibility    = "public"
  force_destroy = false
}

# CAA (ADR-0013 → Hardening): only Let's Encrypt (Caddy on the VM) and Google's CA may issue.
resource "google_dns_record_set" "caa" {
  project      = var.project_id
  managed_zone = google_dns_managed_zone.zone.name
  name         = var.dns_name
  type         = "CAA"
  ttl          = 3600
  rrdatas = [
    "0 issue \"letsencrypt.org\"",
    "0 issue \"pki.goog\"",
    "0 issuewild \";\"",
  ]
}

output "zone" {
  value = {
    name         = google_dns_managed_zone.zone.name
    dns_name     = google_dns_managed_zone.zone.dns_name
    name_servers = google_dns_managed_zone.zone.name_servers
  }
}
