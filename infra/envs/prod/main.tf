# Prod: production (ADR-0007, ADR-0011), and the release images both projects pull.
module "environment" {
  source = "../../modules/environment"

  env        = "prod"
  project_id = var.project_id
  region     = var.region
  zone       = var.zone
  web_domain = "game.snailz3.com"
  lineages   = ["production"]

  # Release images: the 5 newest versions of each image stay for rollback (runbook scenario D);
  # older ones go after 30 days.
  image_repository = {
    id      = "releases"
    cleanup = { keep_recent = 5 }
  }

  database_delete_protection = true
}
