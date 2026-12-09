# Room record store (ADR-0007 → Room record store): Firestore Standard edition, the project's
# `(default)` database (the free tier covers one database per project).
terraform {
  required_providers {
    google = { source = "hashicorp/google" }
  }
}

variable "project_id" {
  type = string
}

variable "location" {
  type = string
}

variable "delete_protection" {
  description = "Refuse database deletion (prod holds real room records)."
  type        = bool
}

resource "google_firestore_database" "default" {
  project     = var.project_id
  name        = "(default)"
  location_id = var.location
  type        = "FIRESTORE_NATIVE"

  delete_protection_state = var.delete_protection ? "DELETE_PROTECTION_ENABLED" : "DELETE_PROTECTION_DISABLED"
  deletion_policy         = "ABANDON"
}

# Closed rooms carry `expireAt = closedAt + 24 h` (ADR-0007, ADR-0017 → Persistence); this TTL
# policy on the `rooms` collection group deletes them, typically within the next 24 hours. The
# field is exempt from single-field indexes: nothing queries it, and TTL fields with indexes
# slow deletes down.
resource "google_firestore_field" "rooms_expire_at" {
  project    = var.project_id
  database   = google_firestore_database.default.name
  collection = "rooms"
  field      = "expireAt"

  ttl_config {}

  index_config {}
}

output "database" {
  value = google_firestore_database.default.name
}
