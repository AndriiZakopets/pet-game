# Not secret. Project IDs are global and permanent: the runbook (step 1) checks they are free
# first. billing_account and state_passphrase come from TF_VAR_* environment variables.
prod_project_id    = "snailz3-game-prod"
nonprod_project_id = "snailz3-game-nonprod"
# Kill switch armed after the simulate test passed in nonprod (owner, 2026-12-12, #143): at G
# (`infra-total` 100 % actual) the guard unlinks billing from nonprod, then prod.
kill_switch_armed = true
