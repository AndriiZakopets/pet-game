#!/bin/bash
# Temporary Google Cloud project for the deploy spike (task-20). Throwaway.
#
#   deploy/spike.sh setup                  new project: billing, $5 budget alert, APIs, Firestore, registry, manifest bucket, IAM
#   deploy/spike.sh images                 build and push the room server and netcode images (local Docker)
#   deploy/spike.sh run-deploy <build>     Cloud Run: deploy build as revision b-<build>, no traffic (first deploy takes 100%)
#   deploy/spike.sh run-promote <build>    Cloud Run: send the main URL's traffic to b-<build> (new rooms land there)
#   deploy/spike.sh manifest <pool> <build>  write the release manifest entry (the drain signal), with a generation precondition;
#                                          pool: standard | realtime | realtime-candidate (the VM starts it dark)
#   deploy/spike.sh vm-up [type]           firewall + realtime VM (COS, Standard tier, ephemeral IP)
#   deploy/spike.sh vm-timing [n]          stop/start the VM n times; time from the start call to a healthy room server
#   deploy/spike.sh vm-stop | vm-start     stop or start the VM
#   deploy/spike.sh vm-tier <STANDARD|PREMIUM>   swap the VM's external address to that network tier
#   deploy/spike.sh vm-type <machine-type> stop, change the machine type, start
#   deploy/spike.sh vm-host <host> <zone>  set rt-host / rt-dns-zone (TLS through a domain), restart the boot script
#   deploy/spike.sh netcode <on|off>       run the task-14 netcode server next to the rooms (8-bot CPU test)
#   deploy/spike.sh vm-logs [n]            rt-boot / rt-sup lines from the serial console
#   deploy/spike.sh urls                   main URL, VM address
#   deploy/spike.sh teardown               delete the budget alert and the whole project
#
# State (project id) lives in deploy/.spike.env (git-ignored). Region europe-central2 (Warsaw).
set -euo pipefail
cd "$(dirname "$0")/.."
STATE=deploy/.spike.env
[ -f "$STATE" ] && . "$STATE"
REGION=europe-central2
ZONE=${GCP_ZONE:-europe-central2-a}
BUDGET_NAME="deploy spike"
VM=room-realtime
SVC=room-standard
TAG=room-realtime

setup() {
  local id=${GCP_PROJECT:-deploy-spike-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')}
  local billing=${GCP_BILLING:-$(gcloud billing accounts list --filter=open=true --format='value(name)' --limit=1 | sed 's|.*/||')}
  [ -n "$billing" ] || { echo "No open billing account: set GCP_BILLING"; exit 1; }
  gcloud projects create "$id" --name="deploy spike temp" --labels=purpose=deploy-spike,task=task-20
  gcloud billing projects link "$id" --billing-account="$billing"
  echo "PROJECT=$id" > "$STATE"
  gcloud services enable compute.googleapis.com run.googleapis.com firestore.googleapis.com artifactregistry.googleapis.com \
    storage.googleapis.com dns.googleapis.com billingbudgets.googleapis.com monitoring.googleapis.com logging.googleapis.com --project="$id"
  gcloud billing budgets create --billing-account="$billing" --display-name="$BUDGET_NAME" --budget-amount=5USD \
    --filter-projects="projects/$id" --threshold-rule=percent=0.5 --threshold-rule=percent=1.0 --billing-project="$id"
  local number
  number=$(gcloud projects describe "$id" --format='value(projectNumber)')
  echo "NUMBER=$number" >> "$STATE"
  gcloud firestore databases create --project="$id" --location="$REGION" --type=firestore-native
  gcloud artifacts repositories create spike --project="$id" --location="$REGION" --repository-format=docker
  gcloud storage buckets create "gs://$id-releases" --project="$id" --location="$REGION" --uniform-bucket-level-access
  gcloud storage buckets update "gs://$id-releases" --versioning
  # Cloud Run and the VM both run as the default compute service account in this throwaway project.
  local sa="$number-compute@developer.gserviceaccount.com"
  for role in roles/datastore.user roles/storage.objectViewer roles/artifactregistry.reader roles/logging.logWriter roles/monitoring.metricWriter roles/dns.admin; do
    gcloud projects add-iam-policy-binding "$id" --member="serviceAccount:$sa" --role="$role" --condition=None --quiet >/dev/null
  done
  echo '{"lineage":"spike","entries":{}}' | gcloud storage cp - "gs://$id-releases/manifests/spike.json" --project="$id"
  gcloud auth configure-docker "$REGION-docker.pkg.dev" --quiet
  echo "project $id ready (billing $billing, \$5 budget alert). Next: deploy/spike.sh images"
}
[ "${1:-}" = setup ] && { setup; exit 0; }

[ -n "${PROJECT:-}" ] || { echo "No $STATE: run deploy/spike.sh setup first"; exit 1; }
G="gcloud --project=$PROJECT --quiet"
REG="$REGION-docker.pkg.dev/$PROJECT/spike"
MANIFEST="gs://$PROJECT-releases/manifests/spike.json"
MAIN_URL="https://$SVC-$NUMBER.$REGION.run.app"
tag_url() { echo "https://b-$1---$SVC-$NUMBER.$REGION.run.app"; }
vm_ip() { $G compute instances describe "$VM" --zone "$ZONE" --format='value(networkInterfaces[0].accessConfigs[0].natIP)'; }
vm_host() { $G compute instances describe "$VM" --zone "$ZONE" --format=json | python -c "import json,sys; d=json.load(sys.stdin); print(next((i['value'] for i in d['metadata'].get('items',[]) if i['key']=='rt-host'),''))"; }
vm_base() { local h; h=$(vm_host); if [ -n "$h" ]; then echo "https://$h"; else echo "http://$(vm_ip)"; fi; }
now() { date +%s.%N; }
since() { awk -v a="$(now)" -v b="$1" 'BEGIN{printf "%.1f", a-b}'; }

manifest_set() { # pool build hostUrl
  local tmp=deploy/.manifest.json gen
  gen=$($G storage objects describe "$MANIFEST" --format='value(generation)')
  $G storage cat "$MANIFEST" | python -c "
import json,sys
m=json.load(sys.stdin); e=m.setdefault('entries',{}).setdefault('$1',{})
if '${4:-}'=='candidate': e['candidate']='$2'
else:
  e.update(build='$2', hostUrl='$3')
  if e.get('candidate')=='$2': del e['candidate']
print(json.dumps(m,separators=(',',':')))" > "$tmp"
  $G storage cp "$tmp" "$MANIFEST" --if-generation-match="$gen" >/dev/null
  rm -f "$tmp"
  echo "manifest: $1 ${4:-build} $2 ${3:+($3)}; was generation $gen"
}

case "${1:-}" in
  images)
    docker build -t "$REG/room:spike" .
    docker build -f netcode.Dockerfile -t "$REG/netcode:spike" ../netcode
    docker push "$REG/room:spike"
    docker push "$REG/netcode:spike"
    ;;
  run-deploy)
    b=${2:?build}
    no_traffic=--no-traffic
    $G run services describe "$SVC" --region "$REGION" >/dev/null 2>&1 || no_traffic=""
    t0=$(now)
    $G run deploy "$SVC" --region "$REGION" --image "$REG/room:spike" $no_traffic --tag "b-$b" \
      --max-instances 1 --min-instances 0 --concurrency 1000 --timeout 3600 --cpu 1 --memory 512Mi \
      --session-affinity --allow-unauthenticated --execution-environment gen2 \
      --set-env-vars "BUILD=$b,POOL=standard,SELF_URL=$(tag_url "$b"),STORE=firestore,GCP_PROJECT=$PROJECT,MANIFEST=$MANIFEST,MANIFEST_POLL_S=${POLL_S:-30},LINEAGE=spike"
    echo "deployed b-$b in $(since "$t0")s"
    # gcloud prints the legacy tag URL (…-<hash>-lm.a.run.app); the deterministic form used as SELF_URL serves the same revision.
    curl -fsS --max-time 20 "$(tag_url "$b")/health" | grep -q "\"build\":\"$b\"" || { echo "tag URL $(tag_url "$b") does not serve build $b"; exit 1; }
    [ -z "$no_traffic" ] && manifest_set standard "$b" "$(tag_url "$b")"
    echo "b-$b: $(tag_url "$b")   main: $MAIN_URL"
    ;;
  run-promote)
    b=${2:?build}
    $G run services update-traffic "$SVC" --region "$REGION" --to-tags "b-$b=100"
    ;;
  manifest)
    pool=${2:?pool}; b=${3:?build}
    case "$pool" in
      standard) manifest_set standard "$b" "$(tag_url "$b")" ;;
      realtime) manifest_set realtime "$b" "$(vm_base)/b/$b" ;;
      realtime-candidate) manifest_set realtime "$b" "" candidate ;;
    esac
    ;;
  vm-up)
    type=${2:-t2d-standard-1}
    if ! $G compute firewall-rules describe "$TAG-allow" >/dev/null 2>&1; then
      $G compute firewall-rules create "$TAG-allow" --direction INGRESS --target-tags "$TAG" \
        --allow tcp:80,tcp:443,tcp:8090,udp:40000-40099,icmp --source-ranges 0.0.0.0/0 \
        --description "Temporary deploy spike (task-20): HTTP(S)/WebSocket, netcode test, WebRTC UDP, ping"
    fi
    $G compute instances create "$VM" --zone "$ZONE" --machine-type "$type" \
      --image-family cos-stable --image-project cos-cloud --boot-disk-size 10GB --boot-disk-type pd-standard \
      --network-tier STANDARD --tags "$TAG" --labels purpose=deploy-spike,task=task-20 \
      --scopes cloud-platform \
      --metadata "rt-image=$REG/room:spike,rt-manifest=$MANIFEST,rt-idle-min=${IDLE_MIN:-15},rt-poll-s=${POLL_S:-30}" \
      --metadata-from-file startup-script=deploy/vm-startup.sh
    echo "VM $VM at $(vm_ip). Next: deploy/spike.sh manifest realtime 1"
    ;;
  vm-timing)
    n=${2:-5}
    for i in $(seq 1 "$n"); do
      $G compute instances stop "$VM" --zone "$ZONE" >/dev/null
      t0=$(now)
      $G compute instances start "$VM" --zone "$ZONE" >/dev/null
      t_api=$(since "$t0")
      base=$(vm_base)
      build=$($G storage cat "$MANIFEST" | python -c "import json,sys; print(json.load(sys.stdin)['entries']['realtime']['build'])")
      until curl -fsS --max-time 2 "$base/b/$build/health" >/dev/null 2>&1; do sleep 0.5; done
      echo "start $i: start call returned after ${t_api}s; healthy room server at $base/b/$build after $(since "$t0")s"
    done
    ;;
  vm-stop) $G compute instances stop "$VM" --zone "$ZONE" ;;
  vm-start) $G compute instances start "$VM" --zone "$ZONE"; echo "ip $(vm_ip)" ;;
  vm-tier)
    tier=${2:?STANDARD or PREMIUM}
    $G compute instances delete-access-config "$VM" --zone "$ZONE" --access-config-name "external-nat" || true
    $G compute instances add-access-config "$VM" --zone "$ZONE" --access-config-name "external-nat" --network-tier "$tier"
    echo "$tier tier, ip $(vm_ip)"
    ;;
  vm-type)
    $G compute instances stop "$VM" --zone "$ZONE"
    $G compute instances set-machine-type "$VM" --zone "$ZONE" --machine-type "${2:?type}"
    $G compute instances start "$VM" --zone "$ZONE"
    ;;
  vm-host)
    $G compute instances add-metadata "$VM" --zone "$ZONE" --metadata "rt-host=${2:?host},rt-dns-zone=${3:?zone}"
    ;;
  netcode)
    if [ "${2:-on}" = on ]; then
      $G compute instances add-metadata "$VM" --zone "$ZONE" \
        --metadata "rt-extra=--network host -e NETCODE_PORT=8090 -e NETCODE_TICK_HZ=256 -e NETCODE_SNAPSHOT_EVERY=1 $REG/netcode:spike"
    else
      $G compute instances remove-metadata "$VM" --zone "$ZONE" --keys rt-extra
    fi
    echo "restart the boot script: deploy/spike.sh vm-stop && deploy/spike.sh vm-start (or wait for the next start)"
    ;;
  vm-logs) $G compute instances get-serial-port-output "$VM" --zone "$ZONE" 2>/dev/null | grep -E 'rt-(boot|sup):' | tail -n "${2:-40}" ;;
  urls) echo "main: $MAIN_URL"; echo "vm:   $(vm_base 2>/dev/null || echo none)"; echo "manifest: $MANIFEST"; $G storage cat "$MANIFEST"; echo ;;
  teardown)
    billing=$($G billing projects describe "$PROJECT" --format='value(billingAccountName)' | sed 's|.*/||')
    if [ -n "$billing" ]; then
      for b in $($G billing budgets list --billing-account="$billing" --billing-project="$PROJECT" \
        --filter="displayName=\"$BUDGET_NAME\" AND budgetFilter.projects:projects/$NUMBER" --format='value(name)'); do
        $G billing budgets delete "$b" --billing-project="$PROJECT"
      done
    fi
    $G projects delete "$PROJECT"
    [ "$(gcloud config get-value project 2>/dev/null)" = "$PROJECT" ] && gcloud config unset project
    rm -f "$STATE"
    echo "project $PROJECT deleted (recoverable for 30 days, then gone); budget alert removed"
    ;;
  *) sed -n '2,22p' "$0"; exit 1 ;;
esac
