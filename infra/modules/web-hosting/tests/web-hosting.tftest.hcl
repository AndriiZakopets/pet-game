# Plan against mocked providers (no cloud calls): the default Hosting site and its custom domain.
mock_provider "google-beta" {}

variables {
  project_id    = "test-nonprod"
  custom_domain = "staging.game.snailz3.com"
}

run "site_and_domain" {
  command = plan

  assert {
    condition     = google_firebase_hosting_site.default.site_id == "test-nonprod"
    error_message = "The project's default site (site ID = project ID)."
  }

  assert {
    condition     = google_firebase_hosting_custom_domain.web.custom_domain == "staging.game.snailz3.com" && google_firebase_hosting_custom_domain.web.wait_dns_verification == false
    error_message = "The custom domain, without blocking the apply on the owner's Cloudflare records."
  }
}
