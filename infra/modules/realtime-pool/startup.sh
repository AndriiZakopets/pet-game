#!/bin/bash
# The realtime VM's startup script (Container-Optimized OS; root, on every boot; ADR-0007 →
# Realtime pool). It opens the host firewall, writes the supervisor's files from instance metadata
# and starts the supervisor (apps/realtime-supervisor) in a Node container with the Docker socket.
# The supervisor does the rest: the A record, Caddy, the room-server containers, the idle stop.
# Rooms never survive a VM stop, so every room-server container left from the last boot goes.
#
# A guard backs up the idle stop: the supervisor touches /var/lib/rt/state/active while a
# container holds rooms, and the guard powers the VM off (which stops it, like the supervisor's
# stop) once that file is older than the idle time plus 10 minutes. It covers a supervisor that
# is down, crash-looping or cannot call the stop API, so the VM's hours stay within budget; a game
# still running at that moment ends with it.
#
# Metadata read here: rt-node-image, rt-idle-min, rt-supervisor-core, rt-supervisor-guards,
# rt-supervisor-main (infra/modules/realtime-pool).
set -euo pipefail
MDB=http://metadata.google.internal/computeMetadata/v1
md() { curl -fsS -H 'Metadata-Flavor: Google' "$MDB/instance/attributes/$1"; }
log() { echo "rt-boot: $*" | tee /dev/console; }

# The guard starts first, so it runs even if anything below fails. It fails closed: a missing
# heartbeat file counts as idle since the epoch.
idle_min=$(md rt-idle-min 2> /dev/null || echo 15)
if [ "$idle_min" -gt 0 ]; then
  mkdir -p /var/lib/rt/state && touch /var/lib/rt/state/active || true
  limit=$(((idle_min + 10) * 60))
  systemctl stop rt-guard.service > /dev/null 2>&1 || true
  systemctl reset-failed rt-guard.service > /dev/null 2>&1 || true
  systemd-run --unit=rt-guard --description='realtime VM idle guard' --property=Restart=always /bin/bash -c \
    "while sleep 60; do age=\$((\$(date +%s) - \$(stat -c %Y /var/lib/rt/state/active 2> /dev/null || echo 0))); if [ \$age -ge $limit ]; then echo \"rt-guard: no rooms reported for \$age s, powering off\" > /dev/console; systemctl poweroff; fi; done" > /dev/null &&
    log "guard started (${limit}s)" || log "guard did not start; the supervisor's idle stop still applies"
fi

# COS drops inbound traffic by default; the VPC firewall (rooms-public) narrows it further.
iptables -w -A INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT
iptables -w -A INPUT -p udp --dport 40000:40099 -j ACCEPT

mkdir -p /var/lib/rt/supervisor/core /var/lib/rt/caddy-data /var/lib/rt/caddy-config /var/lib/rt/caddy-admin /var/lib/rt/state
chmod 700 /var/lib/rt/caddy-admin

md rt-supervisor-core > /var/lib/rt/supervisor/core/supervisor.ts
md rt-supervisor-guards > /var/lib/rt/supervisor/core/guards.ts
md rt-supervisor-main > /var/lib/rt/supervisor/main.ts

node_image=$(md rt-node-image)
for attempt in 1 2 3 4 5; do docker pull --quiet "$node_image" > /dev/null && break; log "pull $node_image failed ($attempt)"; sleep 10; done

docker ps -aq --filter label=pet-game.realtime=room-server | xargs -r docker rm -f > /dev/null
docker rm -f rt-supervisor > /dev/null 2>&1 || true
docker run -d --name rt-supervisor --restart unless-stopped --network host \
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=3 \
  -v /var/run/docker.sock:/var/run/docker.sock -v /var/lib/rt/supervisor:/supervisor:ro \
  -v /var/lib/rt/caddy-admin:/caddy-admin -v /var/lib/rt/state:/state \
  "$node_image" node /supervisor/main.ts > /dev/null
log "supervisor started"
