# Plan against mocked providers (no cloud calls): ADR-0007 → TLS, ADR-0013 → CAA.
mock_provider "google" {}

variables {
  project_id = "test"
  name       = "nonprod-game"
  dns_name   = "nonprod.game.snailz3.com."
}

run "zone_with_caa" {
  command = plan

  assert {
    condition     = google_dns_managed_zone.zone.dns_name == "nonprod.game.snailz3.com." && google_dns_managed_zone.zone.visibility == "public"
    error_message = "Public delegated zone."
  }

  assert {
    condition     = google_dns_record_set.caa.type == "CAA" && toset(google_dns_record_set.caa.rrdatas) == toset(["0 issue \"letsencrypt.org\"", "0 issue \"pki.goog\"", "0 issuewild \";\""])
    error_message = "CAA: only Let's Encrypt and Google's CA, no wildcards."
  }
}

run "dns_name_needs_the_dot" {
  command = plan

  variables {
    dns_name = "nonprod.game.snailz3.com"
  }

  expect_failures = [var.dns_name]
}
