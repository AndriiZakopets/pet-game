output "project_numbers" {
  description = "Project numbers (Cloud Run tag URLs: https://b-<build>---room-standard-<number>.europe-central2.run.app)."
  value       = { for env, p in google_project.env : env => p.number }
}

output "workload_identity_provider" {
  description = "Repository variable GCP_WORKLOAD_IDENTITY_PROVIDER (google-github-actions/auth → workload_identity_provider)."
  value       = google_iam_workload_identity_pool_provider.github_actions.name
}

output "deploy_service_accounts" {
  description = "Repository variables GCP_DEPLOY_RELEASE_SA and GCP_DEPLOY_PREVIEW_SA."
  value = {
    release = google_service_account.deploy_release.email
    preview = google_service_account.deploy_preview.email
  }
}

output "state_bucket" {
  description = "IaC state bucket (backend of every root)."
  value       = google_storage_bucket.state.name
}

output "budget_alerts_topic" {
  description = "Pub/Sub topic the guard function (#143) subscribes to."
  value       = google_pubsub_topic.budget_alerts.id
}
