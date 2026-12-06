#!/bin/bash
# Realtime VM startup script (Container-Optimized OS; runs as root on every boot).
# Sketch of ADR-0007's realtime pool: one TLS proxy, one container per wanted build, a supervisor
# that follows the release manifest, removes drained empty containers and stops an idle VM.
# Instance metadata:
#   rt-image      room server image (the build number comes from the manifest, passed as BUILD)
#   rt-manifest   gs://bucket/object of the release manifest
#   rt-host       optional hostname: TLS through Caddy (Let's Encrypt), A record upserted at boot
#   rt-dns-zone   optional Cloud DNS managed zone (in this project) holding rt-host
#   rt-idle-min   stop the VM after this many idle minutes (default 15, 0 = never)
#   rt-extra      optional `docker run` arguments for one extra container (the netcode CPU test)
#   rt-poll-s     manifest poll seconds for the room servers (default 30)
# Every step logs "rt-boot: <uptime>s ..." to the serial console.
# Throwaway: part of prototypes/deploy-spike (task-20). Not product code.
set -uo pipefail
MDB=http://metadata.google.internal/computeMetadata/v1
md() { curl -fsS -H 'Metadata-Flavor: Google' "$MDB/instance/attributes/$1" 2>/dev/null; }
log() { echo "rt-boot: $(cut -d' ' -f1 /proc/uptime)s $*" > /dev/console; echo "rt-boot: $*"; }
log "startup script begins"

export HOME=/var/lib/rt
mkdir -p "$HOME/caddy-data"
iptables -w -A INPUT -p tcp -m multiport --dports 80,443,8090 -j ACCEPT
iptables -w -A INPUT -p udp --dport 40000:40099 -j ACCEPT

PROJECT=$(curl -fsS -H 'Metadata-Flavor: Google' "$MDB/project/project-id")
IMAGE=$(md rt-image)
HOST=$(md rt-host || true)
ZONE_NAME=$(md rt-dns-zone || true)
IP=$(curl -fsS -H 'Metadata-Flavor: Google' "$MDB/instance/network-interfaces/0/access-configs/0/external-ip")
log "project $PROJECT ip $IP host ${HOST:-none}"

token() { curl -fsS -H 'Metadata-Flavor: Google' "$MDB/instance/service-accounts/default/token" | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p'; }

# ---------- DNS: point rt-host at this boot's ephemeral IP ----------
if [ -n "$HOST" ] && [ -n "$ZONE_NAME" ]; then
  API="https://dns.googleapis.com/dns/v1/projects/$PROJECT/managedZones/$ZONE_NAME/rrsets"
  BODY="{\"name\":\"$HOST.\",\"type\":\"A\",\"ttl\":60,\"rrdatas\":[\"$IP\"]}"
  T=$(token)
  code=$(curl -sS -o /dev/null -w '%{http_code}' -X PATCH -H "Authorization: Bearer $T" -H 'Content-Type: application/json' "$API/$HOST./A" -d "$BODY")
  [ "$code" = 404 ] && code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer $T" -H 'Content-Type: application/json' "$API" -d "$BODY")
  log "dns A $HOST -> $IP (http $code)"
fi

# ---------- docker, registry, proxy ----------
docker-credential-gcr configure-docker --registries=europe-central2-docker.pkg.dev >/dev/null 2>&1
docker network inspect rooms >/dev/null 2>&1 || docker network create rooms >/dev/null
if [ -n "$HOST" ]; then SITE="$HOST"; SCHEME=https; PUBLIC="$HOST"; else SITE=""; SCHEME=http; PUBLIC="$IP"; fi
SITE_BLOCK=""
[ -n "$SITE" ] && SITE_BLOCK=$(printf '%s {
	import routes
}' "$SITE")
cat > "$HOME/Caddyfile" <<CADDY
(routes) {
	@build path_regexp build ^/b/([A-Za-z0-9-]+)(/.*)?\$
	handle @build {
		reverse_proxy rs-{re.build.1}:8080
	}
	handle /api/* {
		reverse_proxy rs-any:8080 # any build: a draining or candidate one redirects room creation to the current build
	}
	handle /healthz {
		respond "ok" 200
	}
}
$SITE_BLOCK
:80 {
	import routes
}
CADDY
if cmp -s "$HOME/Caddyfile" "$HOME/Caddyfile.running" && docker inspect caddy >/dev/null 2>&1; then
  docker start caddy >/dev/null
  log "caddy kept (site ${SITE:-:80 only})"
else
  docker rm -f caddy >/dev/null 2>&1
  docker run -d --name caddy --restart unless-stopped --network rooms -p 80:80 -p 443:443 \
    -v "$HOME/caddy-data:/data" -v "$HOME/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.10.2 >/dev/null
  cp "$HOME/Caddyfile" "$HOME/Caddyfile.running"
  log "caddy started (site ${SITE:-:80 only})"
fi

EXTRA=$(md rt-extra || true)
if [ -n "$EXTRA" ]; then
  docker rm -f extra >/dev/null 2>&1
  # shellcheck disable=SC2086
  docker run -d --name extra $EXTRA >/dev/null && log "extra container started: $EXTRA"
fi

# ---------- supervisor ----------
cat > "$HOME/supervisor.sh" <<'SUP'
#!/bin/bash
# Follow the release manifest: run the wanted build, remove drained empty builds, stop an idle VM.
MDB=http://metadata.google.internal/computeMetadata/v1
md() { curl -fsS -H 'Metadata-Flavor: Google' "$MDB/instance/attributes/$1" 2>/dev/null; }
log() { echo "rt-sup: $(cut -d' ' -f1 /proc/uptime)s $*" > /dev/console; echo "rt-sup: $*"; }
token() { curl -fsS -H 'Metadata-Flavor: Google' "$MDB/instance/service-accounts/default/token" | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p'; }
export HOME=/var/lib/rt # docker-credential-gcr's config for Artifact Registry lives here
PROJECT=$(curl -fsS -H 'Metadata-Flavor: Google' "$MDB/project/project-id")
IMAGE=$(md rt-image); MANIFEST=$(md rt-manifest); POLL=$(md rt-poll-s || echo 30); IDLE_MIN=$(md rt-idle-min || echo 15)
SCHEME=$1; PUBLIC=$2
B=${MANIFEST#gs://}; BUCKET=${B%%/*}; OBJ=${B#*/}; OBJ=${OBJ//\//%2F}
idle_since=$(date +%s); last_want=""; stats_at=0
health() { local ip; ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$1" 2>/dev/null); curl -fsS --max-time 2 "http://$ip:8080/health" 2>/dev/null; }
field() { sed -n "s/.*\"$1\":\([^,}]*\).*/\1/p" | tr -d '"'; }
while true; do
  M=$(curl -fsS -H "Authorization: Bearer $(token)" "https://storage.googleapis.com/storage/v1/b/$BUCKET/o/$OBJ?alt=media" | tr -d ' \n')
  WANT=$(echo "$M" | sed -n 's/.*"realtime":{[^}]*"build":"\([^"]*\)".*/\1/p')
  CAND=$(echo "$M" | sed -n 's/.*"realtime":{[^}]*"candidate":"\([^"]*\)".*/\1/p')
  if [ "$WANT/$CAND" != "$last_want" ]; then log "manifest wants realtime build ${WANT:-none}, candidate ${CAND:-none}"; last_want="$WANT/$CAND"; fi
  for b in $WANT $CAND; do
    docker inspect "rs-$b" >/dev/null 2>&1 && continue
    t0=$(date +%s.%N)
    docker run -d --name "rs-$b" --restart unless-stopped --network rooms --network-alias rs-any \
      -e BUILD="$b" -e POOL=realtime -e SELF_URL="$SCHEME://$PUBLIC/b/$b" -e STORE=firestore -e GCP_PROJECT="$PROJECT" \
      -e MANIFEST="$MANIFEST" -e MANIFEST_POLL_S="$POLL" -e LINEAGE=spike "$IMAGE" >/tmp/rt-run.log 2>&1 \
      || { log "docker run rs-$b failed: $(tail -c 300 /tmp/rt-run.log | tr '\n' ' ')"; sleep 10; continue; }
    for _ in $(seq 1 100); do health "rs-$b" >/dev/null && break; sleep 0.2; done
    log "started rs-$b in $(awk -v a="$(date +%s.%N)" -v b="$t0" 'BEGIN{printf "%.1f", a-b}')s"
  done
  busy=0
  for c in $(docker ps --format '{{.Names}}' | grep '^rs-'); do
    h=$(health "$c"); rooms=$(echo "$h" | field rooms); clients=$(echo "$h" | field clients)
    [ "${clients:-0}" -gt 0 ] && busy=1
    if [ -n "$WANT" ] && [ "$c" != "rs-$WANT" ] && [ "$c" != "rs-$CAND" ] && [ "${rooms:-1}" = 0 ]; then
      docker rm -f "$c" >/dev/null && log "removed drained $c (0 rooms)"
    fi
  done
  now=$(date +%s)
  [ "$busy" = 1 ] && idle_since=$now
  if [ "$IDLE_MIN" -gt 0 ] && [ $((now - idle_since)) -gt $((IDLE_MIN * 60)) ]; then
    log "idle for $IDLE_MIN min, stopping the VM"; poweroff; exit 0
  fi
  if [ $((now - stats_at)) -ge 30 ]; then
    stats_at=$now
    log "stats $(docker stats --no-stream --format '{{.Name}}={{.CPUPerc}}/{{.MemUsage}}' | tr '\n' ' ')"
  fi
  sleep 3
done
SUP
systemctl stop rt-supervisor 2>/dev/null; systemctl reset-failed rt-supervisor 2>/dev/null
# Rooms never survive a VM stop; start every build fresh from the manifest.
docker ps -aq --filter name=^rs- | xargs -r docker rm -f >/dev/null
systemd-run --unit=rt-supervisor bash "$HOME/supervisor.sh" "$SCHEME" "$PUBLIC" >/dev/null
log "supervisor started; startup script done"
