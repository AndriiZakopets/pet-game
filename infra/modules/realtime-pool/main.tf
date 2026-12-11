# Realtime pool (ADR-0007 → Realtime pool): one on-demand VM `room-realtime` per project, its own
# network and firewall (ADR-0013 → Hardening), its service account, and the narrow roles that let
# the standard pool start it and the VM stop itself. Its startup script (startup.sh) runs the
# supervisor (apps/realtime-supervisor, shipped in metadata), which runs Caddy and one room-server
# container per wanted build.
terraform {
  required_providers {
    google = { source = "hashicorp/google" }
  }
}

variable "project_id" {
  type = string
}

variable "region" {
  type = string
}

variable "zone" {
  type = string
}

variable "machine_type" {
  description = "Never a shared-core machine for rooms (ADR-0007)."
  type        = string
  default     = "t2d-standard-1"
}

variable "hostname" {
  description = "Public hostname of the VM, for example `rt.nonprod.game.snailz3.com`."
  type        = string
}

variable "dns_zone_name" {
  description = "Managed zone holding the hostname; the VM may change only this zone."
  type        = string
}

variable "manifest_bucket" {
  description = "Bucket with the release manifests."
  type        = string
}

variable "manifests" {
  description = "Manifest objects this VM follows, for example `manifests/staging.json` (comma-separated in metadata)."
  type        = list(string)
}

variable "image_repositories" {
  description = "Artifact Registry repositories the VM pulls room server images from."
  type = list(object({
    project  = string
    location = string
    name     = string
  }))
}

variable "starters" {
  description = "Members that may start the VM (the standard pool, ADR-0007 → Starting the VM)."
  type        = list(string)
}

variable "idle_stop_minutes" {
  type    = number
  default = 15
}

variable "vm_hour_cap" {
  description = "VM hours a month (ADR-0013 → Cost guards: 80 in prod, 12 in nonprod); the supervisor stops the VM at it."
  type        = number
}

variable "egress_cap_gib" {
  description = "This project's share of the 200 GiB free Standard-tier egress (160 prod, 20 nonprod); at it the VM takes no new rooms."
  type        = number
}

variable "previews" {
  description = "Also run the builds of every manifests/pr-<n>.json in the bucket (nonprod)."
  type        = bool
  default     = false
}

variable "allowed_origins" {
  description = "Web origins every room server on the VM allows; a lineage's own web URLs are added from its manifest."
  type        = list(string)
}

variable "ice_servers" {
  description = "STUN servers: behind Compute Engine's 1:1 NAT a room server learns its public address from them."
  type        = list(string)
  default     = ["stun:stun.l.google.com:19302"]
}

variable "caddy_image" {
  description = "The TLS proxy, pinned by digest."
  type        = string
  default     = "caddy:2.11.6@sha256:3422ce6de165df66534f9b9ba50efaf457114ec961763cc52f5dbdaac2972d73"
}

locals {
  # The supervisor runs on the realtime server's own Node image (Dependabot keeps it current).
  node_image = regex("(?m)^FROM (node:\\S+@sha256:[0-9a-f]{64})", file("${path.module}/../../../apps/room-server-realtime/Dockerfile"))[0]
  supervisor = "${path.module}/../../../apps/realtime-supervisor/src"
}

# --- Network --------------------------------------------------------------------------------

resource "google_compute_network" "rooms" {
  project                 = var.project_id
  name                    = "rooms"
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "rooms" {
  project       = var.project_id
  name          = "rooms-${var.region}"
  region        = var.region
  network       = google_compute_network.rooms.id
  ip_cidr_range = "10.10.0.0/24"
}

# 80/tcp (ACME http-01, redirect), 443/tcp (TLS proxy), 40000-40099/udp (WebRTC); nothing else.
resource "google_compute_firewall" "rooms_public" {
  project       = var.project_id
  name          = "rooms-public"
  network       = google_compute_network.rooms.name
  direction     = "INGRESS"
  source_ranges = ["0.0.0.0/0"]
  target_tags   = ["room-realtime"]

  allow {
    protocol = "tcp"
    ports    = ["80", "443"]
  }

  allow {
    protocol = "udp"
    ports    = ["40000-40099"]
  }
}

# SSH only through IAP TCP forwarding, with OS Login (metadata below).
resource "google_compute_firewall" "rooms_iap_ssh" {
  project       = var.project_id
  name          = "rooms-iap-ssh"
  network       = google_compute_network.rooms.name
  direction     = "INGRESS"
  source_ranges = ["35.235.240.0/20"]
  target_tags   = ["room-realtime"]

  allow {
    protocol = "tcp"
    ports    = ["22"]
  }
}

# --- Identity -------------------------------------------------------------------------------

resource "google_service_account" "vm" {
  project      = var.project_id
  account_id   = "room-realtime"
  display_name = "VM room-realtime (realtime pool) runtime"
}

resource "google_project_iam_member" "vm" {
  for_each = toset([
    "roles/datastore.user", # room records, guard counters (ops/egress-*, ops/vm-hours-*)
    "roles/errorreporting.writer",
    "roles/logging.logWriter", # COS's logging agent (cos_containers)
    "roles/monitoring.metricWriter",
  ])

  project = var.project_id
  role    = each.value
  member  = google_service_account.vm.member
}

resource "google_storage_bucket_iam_member" "vm_manifests" {
  bucket = var.manifest_bucket
  role   = "roles/storage.objectViewer"
  member = google_service_account.vm.member
}

resource "google_artifact_registry_repository_iam_member" "vm_images" {
  for_each = { for r in var.image_repositories : "${r.project}/${r.name}" => r }

  project    = each.value.project
  location   = each.value.location
  repository = each.value.name
  role       = "roles/artifactregistry.reader"
  member     = google_service_account.vm.member
}

# The VM upserts its A record at boot (ADR-0007 → TLS): it may change only its own zone.
resource "google_dns_managed_zone_iam_member" "vm_zone" {
  project      = var.project_id
  managed_zone = var.dns_zone_name
  role         = "roles/dns.admin"
  member       = google_service_account.vm.member
}

resource "google_project_iam_custom_role" "vm_starter" {
  project     = var.project_id
  role_id     = "roomRealtimeStarter"
  title       = "Start the realtime VM"
  description = "ADR-0007 → Starting the VM: granted on the VM only."
  permissions = ["compute.instances.get", "compute.instances.start"]
}

resource "google_project_iam_custom_role" "vm_stopper" {
  project     = var.project_id
  role_id     = "roomRealtimeStopper"
  title       = "Stop the realtime VM"
  description = "The supervisor's idle stop: granted on the VM only."
  permissions = ["compute.instances.get", "compute.instances.stop"]
}

# --- The VM ---------------------------------------------------------------------------------

resource "google_compute_instance" "room_realtime" {
  project      = var.project_id
  name         = "room-realtime"
  zone         = var.zone
  machine_type = var.machine_type
  tags         = ["room-realtime"]
  labels       = { app = "pet-game", pool = "realtime" }

  # Created stopped (cost); afterwards the standard pool starts it and the supervisor stops it, so
  # OpenTofu never changes its running state, and never stops it for an update under live rooms.
  desired_status            = "TERMINATED"
  allow_stopping_for_update = false
  deletion_protection       = false

  boot_disk {
    auto_delete = true
    initialize_params {
      image = "cos-cloud/cos-stable"
      size  = 10
      type  = "pd-standard"
    }
  }

  network_interface {
    subnetwork = google_compute_subnetwork.rooms.id

    # Ephemeral IP ($0 while stopped) on the Standard tier (ADR-0007 → Network).
    access_config {
      network_tier = "STANDARD"
    }
  }

  service_account {
    email  = google_service_account.vm.email
    scopes = ["cloud-platform"]
  }

  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }

  scheduling {
    automatic_restart   = true
    on_host_maintenance = "MIGRATE"
    provisioning_model  = "STANDARD"
  }

  # Read by the startup script and the supervisor (apps/realtime-supervisor/src/main.ts). A change
  # applies in place, without a stop; the VM picks it up at its next boot.
  metadata = {
    enable-oslogin = "TRUE"
    # COS's logging agent sends the containers' json-file logs to Cloud Logging, parsed (#143).
    google-logging-enabled = "true"
    startup-script         = file("${path.module}/startup.sh")
    rt-host                = var.hostname
    rt-dns-zone            = var.dns_zone_name
    rt-manifests           = join(",", [for m in var.manifests : "gs://${var.manifest_bucket}/${m}"])
    rt-previews            = tostring(var.previews)
    rt-idle-min            = tostring(var.idle_stop_minutes)
    rt-allowed-origins     = join(",", var.allowed_origins)
    rt-ice-servers         = join(",", var.ice_servers)
    rt-caddy-image         = var.caddy_image
    rt-node-image          = local.node_image
    rt-supervisor-core     = file("${local.supervisor}/core/supervisor.ts")
    rt-supervisor-main     = file("${local.supervisor}/main.ts")
    rt-supervisor-guards   = file("${local.supervisor}/core/guards.ts")
    rt-vm-hour-cap         = tostring(var.vm_hour_cap)
    rt-egress-cap-gib      = tostring(var.egress_cap_gib)
  }

  lifecycle {
    ignore_changes = [desired_status, boot_disk[0].initialize_params[0].image]
  }
}

resource "google_compute_instance_iam_member" "starters" {
  for_each = toset(var.starters)

  project       = var.project_id
  zone          = var.zone
  instance_name = google_compute_instance.room_realtime.name
  role          = google_project_iam_custom_role.vm_starter.id
  member        = each.value
}

resource "google_compute_instance_iam_member" "self_stop" {
  project       = var.project_id
  zone          = var.zone
  instance_name = google_compute_instance.room_realtime.name
  role          = google_project_iam_custom_role.vm_stopper.id
  member        = google_service_account.vm.member
}

output "instance" {
  value = {
    name     = google_compute_instance.room_realtime.name
    zone     = google_compute_instance.room_realtime.zone
    hostname = var.hostname
  }
}

output "service_account" {
  value = google_service_account.vm.email
}
