# Nonprod: staging and every preview (ADR-0007, ADR-0011). One shared realtime VM.
module "environment" {
  source = "../../modules/environment"

  env        = "nonprod"
  project_id = var.project_id
  region     = var.region
  zone       = var.zone
  web_domain = "staging.game.snailz3.com"

  # The VM follows staging; previews (`pr-<n>`) add their manifests at runtime (#141).
  lineages = ["staging"]

  # Preview images, deleted after 7 days (ADR-0007 → Per-PR previews).
  image_repository = {
    id      = "previews"
    cleanup = { delete_after_days = 7 }
  }

  release_repository = {
    project  = var.prod_project_id
    location = var.region
    name     = "releases"
  }

  database_delete_protection = false
}

# The VM wrote the `rt.` record before OpenTofu managed it (#198). Adopting it keeps the address of a
# VM that may be running at the apply, where the provider's create would replace the record with the
# placeholder. Prod's VM had never booted (2026-12-12: its zone answered NXDOMAIN), so prod's record
# is created. `tofu test` cannot plan an import against mocked providers, so the block applies to
# the real project only. Remove it once an apply has imported the record.
import {
  for_each = var.project_id == "snailz3-game-nonprod" ? toset(["rt"]) : toset([])
  to       = module.environment.module.dns_zone.google_dns_record_set.rt
  id       = "projects/${var.project_id}/managedZones/nonprod-game/rrsets/rt.nonprod.game.snailz3.com./A"
}
