#!/bin/bash
# Temporary Google Cloud VM for the live netcode prototype (task-14). Throwaway.
#
#   deploy/gcp.sh setup     create a new project (billing linked, $5 budget alert) and make it gcloud's default
#   deploy/gcp.sh up        create (or start) the VM + firewall rule, then push
#   deploy/gcp.sh push      upload the current code and deploy/netcode.env (VM redeploys in seconds)
#   deploy/gcp.sh status    VM state, address, health
#   deploy/gcp.sh logs      server log lines from the serial console
#   deploy/gcp.sh down      stop the VM (disk kept, ≈ $0.5/month; no CPU charges)
#   deploy/gcp.sh destroy   delete the VM and the firewall rule
#   deploy/gcp.sh teardown  destroy, delete the budget alert and the whole project (everything setup made)
#
# From zero: gcloud auth login; deploy/gcp.sh setup; deploy/gcp.sh up   (≈ 3 minutes)
# Settings (env): GCP_PROJECT (default: gcloud's current project), GCP_ZONE
# (europe-central2-a, Warsaw), VM_NAME (netcode-proto), VM_TYPE (e2-small),
# IDLE_MIN (60: the VM stops itself after this many minutes without players),
# GCP_BILLING (setup: billing account id; default: the first open one).
set -euo pipefail
cd "$(dirname "$0")/.."
BUDGET_NAME="netcode prototype"

setup() {
  local id=${GCP_PROJECT:-netcode-proto-$(od -An -N3 -tx1 /dev/urandom | tr -d ' 
')}
  local billing=${GCP_BILLING:-$(gcloud billing accounts list --filter=open=true --format='value(name)' --limit=1 | sed 's|.*/||')}
  [ -n "$billing" ] || { echo "No open billing account: set GCP_BILLING"; exit 1; }
  gcloud projects create "$id" --name="netcode prototype temp" --labels=purpose=netcode-prototype
  gcloud billing projects link "$id" --billing-account="$billing"
  gcloud services enable compute.googleapis.com billingbudgets.googleapis.com --project="$id"
  gcloud billing budgets create --billing-account="$billing" --display-name="$BUDGET_NAME" --budget-amount=5USD     --filter-projects="projects/$id" --threshold-rule=percent=0.5 --threshold-rule=percent=1.0 --billing-project="$id"
  gcloud config set project "$id"
  echo "project $id ready (billing $billing, \$5 budget alert). Next: deploy/gcp.sh up"
}
[ "${1:-}" = setup ] && { setup; exit 0; }

PROJECT=${GCP_PROJECT:-$(gcloud config get-value project 2>/dev/null)}
ZONE=${GCP_ZONE:-europe-central2-a}
NAME=${VM_NAME:-netcode-proto}
TYPE=${VM_TYPE:-e2-small}
IDLE_MIN=${IDLE_MIN:-60}
TAG=netcode-proto
[ -n "$PROJECT" ] || { echo "Set GCP_PROJECT or run: gcloud config set project <id>"; exit 1; }
G="gcloud --project=$PROJECT --quiet"

exists() { $G compute instances describe "$NAME" --zone "$ZONE" --format='value(status)' 2>/dev/null; }
ip() { $G compute instances describe "$NAME" --zone "$ZONE" --format='value(networkInterfaces[0].accessConfigs[0].natIP)'; }

push() {
  local tmp=deploy/.build # relative: gcloud on Windows does not see Git Bash's /tmp
  rm -rf "$tmp" && mkdir -p "$tmp"
  tar -czf "$tmp/bundle.tgz" package.json package-lock.json src web live
  base64 -w0 "$tmp/bundle.tgz" > "$tmp/bundle.b64"
  local size
  size=$(wc -c < "$tmp/bundle.b64")
  [ "$size" -lt 250000 ] || { echo "bundle too big for metadata: $size bytes"; exit 1; }
  local version
  version=$(date -u +%Y%m%d%H%M%S)
  $G compute instances add-metadata "$NAME" --zone "$ZONE" \
    --metadata-from-file "netcode-bundle=$tmp/bundle.b64,netcode-env=deploy/netcode.env" \
    --metadata "netcode-idle-min=$IDLE_MIN,netcode-version=$version"
  rm -rf "$tmp"
  echo "pushed version $version ($size bytes); the VM redeploys within a few seconds"
}

case "${1:-}" in
  up)
    $G services enable compute.googleapis.com
    if ! $G compute firewall-rules describe "$TAG-allow" >/dev/null 2>&1; then
      $G compute firewall-rules create "$TAG-allow" --direction INGRESS --target-tags "$TAG" \
        --allow tcp:80,udp:40000-40099 --source-ranges 0.0.0.0/0 \
        --description "Temporary netcode prototype (task-14): HTTP/WebSocket and WebRTC UDP"
    fi
    case "$(exists)" in
      "")
        $G compute instances create "$NAME" --zone "$ZONE" --machine-type "$TYPE" \
          --image-family debian-12 --image-project debian-cloud \
          --boot-disk-size 10GB --boot-disk-type pd-standard \
          --tags "$TAG" --labels purpose=netcode-prototype,task=task-14 \
          --metadata-from-file startup-script=deploy/startup.sh
        ;;
      TERMINATED | STOPPED | SUSPENDED) $G compute instances start "$NAME" --zone "$ZONE" ;;
    esac
    push
    echo "open: http://$(ip)/   (first boot installs Node: allow ~1–2 minutes)"
    ;;
  push) push ;;
  status)
    echo "state: $(exists || echo missing)"
    if [ "$(exists)" = RUNNING ]; then
      echo "url:   http://$(ip)/"
      curl -fsS --max-time 5 "http://$(ip)/healthz" && echo || echo "(server not answering yet)"
    fi
    ;;
  logs) $G compute instances get-serial-port-output "$NAME" --zone "$ZONE" 2>/dev/null | grep -E 'netcode|node\[' | tail -n "${2:-40}" ;;
  down) $G compute instances stop "$NAME" --zone "$ZONE" ;;
  destroy)
    $G compute instances delete "$NAME" --zone "$ZONE" || true
    $G compute firewall-rules delete "$TAG-allow" || true
    ;;
  teardown)
    $G compute instances delete "$NAME" --zone "$ZONE" 2>/dev/null || true
    $G compute firewall-rules delete "$TAG-allow" 2>/dev/null || true
    billing=$($G billing projects describe "$PROJECT" --format='value(billingAccountName)' | sed 's|.*/||')
    number=$($G projects describe "$PROJECT" --format='value(projectNumber)')
    if [ -n "$billing" ]; then
      for b in $($G billing budgets list --billing-account="$billing" --billing-project="$PROJECT"         --filter="displayName=\"$BUDGET_NAME\" AND budgetFilter.projects:projects/$number" --format='value(name)'); do
        $G billing budgets delete "$b" --billing-project="$PROJECT"
      done
    fi
    $G projects delete "$PROJECT"
    [ "$(gcloud config get-value project 2>/dev/null)" = "$PROJECT" ] && gcloud config unset project
    echo "project $PROJECT deleted (Google keeps it recoverable for 30 days, then it is gone); nothing else remains"
    ;;
  *) sed -n '2,20p' "$0"; exit 1 ;;
esac
