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
