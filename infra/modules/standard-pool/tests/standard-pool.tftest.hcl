# Plan against mocked providers (no cloud calls): ADR-0007 → Standard pool, ADR-0013 → Caps.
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

variables {
  project_id = "test"
  region     = "europe-central2"
  deployers  = ["serviceAccount:deploy-preview@test.iam.gserviceaccount.com"]
}

run "service" {
  command = plan

  assert {
    condition     = google_cloud_run_v2_service.room_standard.name == "room-standard" && google_cloud_run_v2_service.room_standard.scaling[0].max_instance_count == 5 && google_cloud_run_v2_service.room_standard.invoker_iam_disabled
    error_message = "Public room-standard with service --max 5."
  }

  assert {
    condition = (
      google_cloud_run_v2_service.room_standard.template[0].timeout == "3600s" &&
      google_cloud_run_v2_service.room_standard.template[0].max_instance_request_concurrency == 1000 &&
      google_cloud_run_v2_service.room_standard.template[0].session_affinity &&
      google_cloud_run_v2_service.room_standard.template[0].scaling[0].max_instance_count == 1 &&
      google_cloud_run_v2_service.room_standard.template[0].scaling[0].min_instance_count == 0
    )
    error_message = "ADR-0007 revision settings: 3600 s, concurrency 1000, affinity, 0..1 instances per revision."
  }

  assert {
    condition = (
      google_cloud_run_v2_service.room_standard.template[0].containers[0].resources[0].cpu_idle &&
      google_cloud_run_v2_service.room_standard.template[0].containers[0].resources[0].limits.cpu == "1" &&
      google_cloud_run_v2_service.room_standard.template[0].containers[0].resources[0].limits.memory == "512Mi" &&
      contains([for e in google_cloud_run_v2_service.room_standard.template[0].containers[0].env : "${e.name}=${e.value}"], "HOST=0.0.0.0")
    )
    error_message = "1 vCPU, 512 MiB, request-based billing, HOST=0.0.0.0 (#138 review)."
  }

  assert {
    condition     = toset(keys(google_project_iam_member.runtime)) == toset(["roles/cloudtrace.agent", "roles/datastore.user", "roles/errorreporting.writer", "roles/logging.logWriter", "roles/monitoring.metricWriter"])
    error_message = "The runtime account has only its workload's roles."
  }

  assert {
    condition     = length(google_service_account_iam_member.deployers) == 1
    error_message = "Deployers may act as the runtime account."
  }
}
