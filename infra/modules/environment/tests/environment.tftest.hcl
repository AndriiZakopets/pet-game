# Plan of one environment against mocked providers (no cloud calls): the wiring between the
# modules and the grants that differ between nonprod and prod (ADR-0007, ADR-0012).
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

mock_provider "google-beta" {}

variables {
  region                     = "europe-central2"
  zone                       = "europe-central2-a"
  release_repository         = null
  database_delete_protection = true
}

run "nonprod" {
  command = plan

  variables {
    env              = "nonprod"
    project_id       = "test-nonprod"
    web_domain       = "staging.game.snailz3.com"
    lineages         = ["staging"]
    image_repository = { id = "previews", cleanup = { delete_after_days = 7 } }
    release_repository = {
      project  = "test-prod"
      location = "europe-central2"
      name     = "releases"
    }
  }

  assert {
    condition     = output.realtime_hostname == "rt.nonprod.game.snailz3.com"
    error_message = "ADR-0011 hostnames."
  }

  assert {
    condition     = strcontains(google_storage_bucket_iam_member.preview_manifests[0].condition[0].expression, "/objects/manifests/pr-\")") && google_storage_bucket_iam_member.preview_manifests[0].member == "serviceAccount:deploy-preview@test-nonprod.iam.gserviceaccount.com"
    error_message = "deploy-preview writes only pr-* manifests."
  }

  assert {
    condition     = google_artifact_registry_repository_iam_member.cloud_run_release_images[0].project == "test-prod" && google_artifact_registry_repository_iam_member.cloud_run_release_images[0].member == "serviceAccount:service-123456789012@serverless-robot-prod.iam.gserviceaccount.com"
    error_message = "Nonprod's Cloud Run pulls release images from prod."
  }

  assert {
    condition     = length(google_storage_bucket_iam_member.agent_reader.condition) == 0 && google_storage_bucket_iam_member.agent_reader.member == "serviceAccount:agent-reader@test-nonprod.iam.gserviceaccount.com"
    error_message = "agent-reader reads every release object in nonprod."
  }
}

run "prod" {
  command = plan

  variables {
    env              = "prod"
    project_id       = "test-prod"
    web_domain       = "game.snailz3.com"
    lineages         = ["production"]
    image_repository = { id = "releases", cleanup = { keep_recent = 5 } }
  }

  assert {
    condition     = output.realtime_hostname == "rt.prod.game.snailz3.com"
    error_message = "ADR-0011 hostnames."
  }

  assert {
    condition     = length(google_storage_bucket_iam_member.preview_manifests) == 0 && length(google_artifact_registry_repository_iam_member.cloud_run_release_images) == 0
    error_message = "deploy-preview gets nothing in prod; prod pulls from its own repository."
  }

  assert {
    condition     = google_storage_bucket_iam_member.agent_reader.condition[0].expression == "resource.name == \"projects/_/buckets/test-prod-releases/objects/manifests/production.json\""
    error_message = "agent-reader reads only the production manifest in prod."
  }
}

run "env_name_is_checked" {
  command = plan

  variables {
    env              = "staging"
    project_id       = "test"
    web_domain       = "x.example"
    lineages         = ["staging"]
    image_repository = { id = "releases", cleanup = { keep_recent = 5 } }
  }

  expect_failures = [var.env]
}
