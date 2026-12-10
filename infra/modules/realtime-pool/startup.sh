#!/bin/bash
# The realtime VM's startup script (Container-Optimized OS; root, on every boot; ADR-0007 →
# Realtime pool). It opens the host firewall, writes the supervisor's files from instance metadata
# and starts the supervisor (apps/realtime-supervisor) in a Node container with the Docker socket.
# The supervisor does the rest: the A record, Caddy, the room-server containers, the idle stop.
# Rooms never survive a VM stop, so every room-server container left from the last boot goes.
#
# Metadata read here: rt-node-image, rt-supervisor-core, rt-supervisor-main (infra/modules/realtime-pool).
set -euo pipefail
MDB=http://metadata.google.internal/computeMetadata/v1
md() { curl -fsS -H 'Metadata-Flavor: Google' "$MDB/instance/attributes/$1"; }
log() { echo "rt-boot: $*" | tee /dev/console; }

# COS drops inbound traffic by default; the VPC firewall (rooms-public) narrows it further.
iptables -w -A INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT
iptables -w -A INPUT -p udp --dport 40000:40099 -j ACCEPT

mkdir -p /var/lib/rt/supervisor /var/lib/rt/caddy-data /var/lib/rt/caddy-config
md rt-supervisor-core > /var/lib/rt/supervisor/core.ts
md rt-supervisor-main > /var/lib/rt/supervisor/main.ts

node_image=$(md rt-node-image)
for attempt in 1 2 3 4 5; do docker pull --quiet "$node_image" > /dev/null && break; log "pull $node_image failed ($attempt)"; sleep 10; done

docker ps -aq --filter label=pet-game.realtime=room-server | xargs -r docker rm -f > /dev/null
docker rm -f rt-supervisor > /dev/null 2>&1 || true
docker run -d --name rt-supervisor --restart unless-stopped --network host --log-driver gcplogs \
  -v /var/run/docker.sock:/var/run/docker.sock -v /var/lib/rt/supervisor:/supervisor:ro \
  "$node_image" node /supervisor/main.ts > /dev/null
log "supervisor started"
