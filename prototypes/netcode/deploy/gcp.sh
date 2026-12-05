#!/bin/bash
# Temporary Google Cloud VM for the live netcode prototype (task-14). Throwaway.
#
#   deploy/gcp.sh up        create (or start) the VM + firewall rule, then push
#   deploy/gcp.sh push      upload the current code and deploy/netcode.env (VM redeploys in seconds)
#   deploy/gcp.sh status    VM state, address, health
#   deploy/gcp.sh logs      server log lines from the serial console
#   deploy/gcp.sh down      stop the VM (disk kept, ≈ $0.5/month; no CPU charges)
#   deploy/gcp.sh destroy   delete the VM and the firewall rule
#
# Settings (env): GCP_PROJECT (default: gcloud's current project), GCP_ZONE
# (europe-central2-a, Warsaw), VM_NAME (netcode-proto), VM_TYPE (e2-small),
# IDLE_MIN (60: the VM stops itself after this many minutes without players).
set -euo pipefail
cd "$(dirname "$0")/.."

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
  *) sed -n '2,15p' "$0"; exit 1 ;;
esac
