# Plan of the whole nonprod root against mocked providers (no credentials, no cloud calls). Module
# details are tested in infra/modules/*/tests; this checks the root's own inputs.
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
  state_passphrase = "test-passphrase-not-a-secret"
  project_id       = "test-nonprod"
  prod_project_id  = "test-prod"
}

run "plans" {
  command = plan

  assert {
    condition     = output.environment.realtime_hostname == "rt.nonprod.game.snailz3.com"
    error_message = "The VM's hostname under the nonprod zone."
  }

  assert {
    condition     = output.environment.web.domain == "staging.game.snailz3.com"
    error_message = "ADR-0011: the web hostname of this environment."
  }
}

run "passphrase_is_long_enough" {
  command = plan

  variables {
    state_passphrase = "short"
  }

  expect_failures = [var.state_passphrase]
}
