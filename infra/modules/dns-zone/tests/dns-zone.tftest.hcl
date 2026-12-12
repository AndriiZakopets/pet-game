# Plan against mocked providers (no cloud calls): ADR-0007 → TLS, ADR-0013 → CAA, #198 → rt. record.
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

# The `rt.` record exists before the VM's first boot, so no resolver caches an NXDOMAIN for the
# zone's negative TTL (300 s) while the standard pool waits 90 s for the VM (#198).
run "rt_record_exists_before_the_first_boot" {
  command = plan

  assert {
    condition     = google_dns_record_set.rt.name == "rt.nonprod.game.snailz3.com." && google_dns_record_set.rt.type == "A"
    error_message = "The realtime VM's A record, in the zone."
  }

  assert {
    condition     = google_dns_record_set.rt.ttl == 60 && google_dns_record_set.rt.rrdatas == tolist(["192.0.2.1"])
    error_message = "TTL 60 like the VM's upserts, placeholder TEST-NET-1 address until the first boot."
  }
}

# The VM points the record at each boot's address; a later apply must not put the placeholder back.
# Changing the configured address stands in for the VM's change: either way state and configuration
# differ in rrdatas alone, and the plan keeps state's.
run "rt_record_applied" {
  command = apply

  variables {
    rt_placeholder = "203.0.113.7"
  }
}

run "rt_record_address_is_ignored" {
  command = plan

  assert {
    condition     = google_dns_record_set.rt.rrdatas == tolist(["203.0.113.7"])
    error_message = "rrdatas is ignored: the plan keeps the address in state, not the configured one."
  }
}

run "dns_name_needs_the_dot" {
  command = plan

  variables {
    dns_name = "nonprod.game.snailz3.com"
  }

  expect_failures = [var.dns_name]
}
