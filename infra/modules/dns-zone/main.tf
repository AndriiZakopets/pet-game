# One delegated Cloud DNS zone per environment (ADR-0007 → TLS, ADR-0011 → hostnames), holding only
# the realtime VM's `rt.` A record, which the VM points at its address at boot, and CAA. The owner
# adds the NS records at Cloudflare (docs/runbooks/infra-bootstrap.md).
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

variable "rt_placeholder" {
  description = "Address of the `rt.` record until the VM's first boot; later changes are ignored."
  type        = string
  default     = "192.0.2.1" # TEST-NET-1 (RFC 5737): routes nowhere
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

# The realtime VM's hostname. OpenTofu creates it with a placeholder, so it exists before the VM's
# first boot: resolvers that asked earlier would cache the NXDOMAIN for the zone's negative TTL
# (300 s), longer than the standard pool waits for the VM, and every start would fail (#198). The
# supervisor PATCHes rrdatas at each boot (apps/realtime-supervisor); OpenTofu leaves them alone.
resource "google_dns_record_set" "rt" {
  project      = var.project_id
  managed_zone = google_dns_managed_zone.zone.name
  name         = "rt.${var.dns_name}"
  type         = "A"
  ttl          = 60 # the supervisor's own TTL (aRecord)
  rrdatas      = [var.rt_placeholder]

  lifecycle {
    ignore_changes = [rrdatas]
  }
}

output "zone" {
  value = {
    name         = google_dns_managed_zone.zone.name
    dns_name     = google_dns_managed_zone.zone.dns_name
    name_servers = google_dns_managed_zone.zone.name_servers
  }
}
