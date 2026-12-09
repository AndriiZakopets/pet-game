# Plan against mocked providers (no cloud calls): ADR-0007 → Room record store.
mock_provider "google" {}

variables {
  project_id        = "test"
  location          = "europe-central2"
  delete_protection = true
}

run "database_and_ttl" {
  command = plan

  assert {
    condition     = google_firestore_database.default.name == "(default)" && google_firestore_database.default.type == "FIRESTORE_NATIVE" && google_firestore_database.default.location_id == "europe-central2"
    error_message = "The free-tier (default) database in Warsaw."
  }

  assert {
    condition     = google_firestore_database.default.delete_protection_state == "DELETE_PROTECTION_ENABLED"
    error_message = "Delete protection follows the input."
  }

  assert {
    condition     = google_firestore_field.rooms_expire_at.collection == "rooms" && google_firestore_field.rooms_expire_at.field == "expireAt" && length(google_firestore_field.rooms_expire_at.ttl_config) == 1
    error_message = "TTL policy on rooms.expireAt (#138: closed records go 24 h after closing)."
  }
}

run "unprotected" {
  command = plan

  variables {
    delete_protection = false
  }

  assert {
    condition     = google_firestore_database.default.delete_protection_state == "DELETE_PROTECTION_DISABLED"
    error_message = "Nonprod data is synthetic."
  }
}
