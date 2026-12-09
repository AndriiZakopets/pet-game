# Plan against mocked providers (no cloud calls): ADR-0007 → manifests and images.
mock_provider "google" {}

variables {
  project_id    = "test"
  location      = "europe-central2"
  repository_id = "previews"
  image_cleanup = { delete_after_days = 7 }
}

run "preview_images_expire" {
  command = plan

  assert {
    condition     = google_storage_bucket.releases.name == "test-releases" && google_storage_bucket.releases.versioning[0].enabled && google_storage_bucket.releases.public_access_prevention == "enforced"
    error_message = "Versioned, private <project>-releases bucket (manifest generations)."
  }

  assert {
    condition     = length(google_artifact_registry_repository.images.cleanup_policies) == 1 && one([for p in google_artifact_registry_repository.images.cleanup_policies : p.condition[0].older_than]) == "604800s"
    error_message = "Preview images are deleted after 7 days."
  }
}

run "release_images_kept" {
  command = plan

  variables {
    repository_id = "releases"
    image_cleanup = { keep_recent = 5 }
  }

  assert {
    condition     = one([for p in google_artifact_registry_repository.images.cleanup_policies : p.most_recent_versions[0].keep_count if p.action == "KEEP"]) == 5
    error_message = "The 5 newest release images stay for rollback."
  }
}

run "exactly_one_cleanup_rule" {
  command = plan

  variables {
    image_cleanup = { keep_recent = 5, delete_after_days = 7 }
  }

  expect_failures = [var.image_cleanup]
}
