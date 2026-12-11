# Plan against mocked providers (no cloud calls): ADR-0007 → Realtime pool, ADR-0013 → Hardening.
mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      email  = "mock@test.iam.gserviceaccount.com"
      member = "serviceAccount:mock@test.iam.gserviceaccount.com"
      name   = "projects/test/serviceAccounts/mock@test.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_project_iam_custom_role" {
    defaults = {
      id = "projects/test/roles/mock"
    }
  }
  mock_data "google_project" {
    defaults = {
      number = "123456789012"
    }
  }
}

variables {
  project_id         = "test"
  region             = "europe-central2"
  zone               = "europe-central2-a"
  hostname           = "rt.nonprod.game.snailz3.com"
  dns_zone_name      = "nonprod-game"
  manifest_bucket    = "test-releases"
  manifests          = ["manifests/staging.json"]
  image_repositories = [{ project = "test", location = "europe-central2", name = "previews" }, { project = "test-prod", location = "europe-central2", name = "releases" }]
  starters           = ["serviceAccount:room-standard@test.iam.gserviceaccount.com"]
  allowed_origins    = ["https://staging.game.snailz3.com", "https://test.web.app"]
  vm_hour_cap        = 12
  egress_cap_gib     = 20
}

run "vm" {
  command = plan

  assert {
    condition = (
      google_compute_instance.room_realtime.machine_type == "t2d-standard-1" &&
      google_compute_instance.room_realtime.desired_status == "TERMINATED" &&
      google_compute_instance.room_realtime.allow_stopping_for_update == false &&
      google_compute_instance.room_realtime.network_interface[0].access_config[0].network_tier == "STANDARD"
    )
    error_message = "t2d-standard-1, created stopped, never stopped by OpenTofu, Standard tier."
  }

  assert {
    condition = (
      google_compute_instance.room_realtime.metadata["enable-oslogin"] == "TRUE" &&
      google_compute_instance.room_realtime.metadata["rt-host"] == "rt.nonprod.game.snailz3.com" &&
      google_compute_instance.room_realtime.metadata["rt-manifests"] == "gs://test-releases/manifests/staging.json" &&
      google_compute_instance.room_realtime.metadata["rt-idle-min"] == "15"
    )
    error_message = "OS Login on; hostname, manifests and the 15-minute idle stop in metadata."
  }

  assert {
    condition = (
      strcontains(google_compute_instance.room_realtime.metadata["startup-script"], "node /supervisor/main.ts") &&
      strcontains(google_compute_instance.room_realtime.metadata["startup-script"], "systemd-run --unit=rt-guard") &&
      strcontains(google_compute_instance.room_realtime.metadata["rt-supervisor-main"], "from \"./core/supervisor.ts\"") &&
      strcontains(google_compute_instance.room_realtime.metadata["rt-supervisor-core"], "export function plan(") &&
      strcontains(google_compute_instance.room_realtime.metadata["rt-supervisor-main"], "from \"./core/guards.ts\"") &&
      strcontains(google_compute_instance.room_realtime.metadata["rt-supervisor-guards"], "export function guardState(") &&
      strcontains(google_compute_instance.room_realtime.metadata["startup-script"], "md rt-supervisor-guards > /var/lib/rt/supervisor/core/guards.ts") &&
      can(regex("^node:26[^@]*@sha256:[0-9a-f]{64}$", google_compute_instance.room_realtime.metadata["rt-node-image"])) &&
      can(regex("^caddy:[0-9.]+@sha256:[0-9a-f]{64}$", google_compute_instance.room_realtime.metadata["rt-caddy-image"])) &&
      google_compute_instance.room_realtime.metadata["rt-previews"] == "false" &&
      google_compute_instance.room_realtime.metadata["rt-allowed-origins"] == "https://staging.game.snailz3.com,https://test.web.app" &&
      google_compute_instance.room_realtime.metadata["rt-ice-servers"] == "stun:stun.l.google.com:19302"
    )
    error_message = "The startup script starts the idle guard and runs the supervisor from metadata on the realtime image's Node; pinned images; origins and STUN."
  }

  assert {
    condition     = google_compute_instance.room_realtime.shielded_instance_config[0].enable_secure_boot
    error_message = "Shielded VM."
  }
}

run "firewall_and_roles" {
  command = plan

  assert {
    condition     = toset(flatten([for a in google_compute_firewall.rooms_public.allow : [for p in a.ports : "${a.protocol}/${p}"]])) == toset(["tcp/80", "tcp/443", "udp/40000-40099"])
    error_message = "Public firewall: 80/tcp, 443/tcp, 40000-40099/udp only."
  }

  assert {
    condition     = google_compute_firewall.rooms_iap_ssh.source_ranges == toset(["35.235.240.0/20"]) && toset(flatten([for a in google_compute_firewall.rooms_iap_ssh.allow : a.ports])) == toset(["22"])
    error_message = "SSH only from IAP."
  }

  assert {
    condition     = toset(google_project_iam_custom_role.vm_starter.permissions) == toset(["compute.instances.get", "compute.instances.start"]) && toset(google_project_iam_custom_role.vm_stopper.permissions) == toset(["compute.instances.get", "compute.instances.stop"])
    error_message = "Start for the standard pool, stop for the VM itself, nothing more."
  }

  assert {
    condition     = length(google_compute_instance_iam_member.starters) == 1 && length(google_artifact_registry_repository_iam_member.vm_images) == 2
    error_message = "One starter; images pulled from both repositories."
  }

  assert {
    condition     = google_dns_managed_zone_iam_member.vm_zone.managed_zone == "nonprod-game"
    error_message = "DNS rights only on its own zone."
  }
}

run "cost_caps_in_metadata" {
  command = plan

  assert {
    condition     = google_compute_instance.room_realtime.metadata["rt-vm-hour-cap"] == "12" && google_compute_instance.room_realtime.metadata["rt-egress-cap-gib"] == "20"
    error_message = "The supervisor reads the VM-hour cap and the egress share from metadata (ADR-0013 → Cost guards)."
  }
}

run "container_logs_parsed" {
  command = plan

  assert {
    condition = (
      google_compute_instance.room_realtime.metadata["google-logging-enabled"] == "true" &&
      strcontains(google_compute_instance.room_realtime.metadata["startup-script"], "--log-driver json-file") &&
      !strcontains(google_compute_instance.room_realtime.metadata["startup-script"], "gcplogs") &&
      strcontains(google_compute_instance.room_realtime.metadata["rt-supervisor-core"], "Type: \"json-file\"") &&
      !strcontains(google_compute_instance.room_realtime.metadata["rt-supervisor-core"], "Type: \"gcplogs\"")
    )
    error_message = "The VM's containers log through json-file and COS's logging agent, which parses JSON lines and their severity (#143); gcplogs sends them unparsed."
  }
}
