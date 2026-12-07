#!/bin/bash
# VM startup script (runs as root on every boot of the temporary prototype VM).
# Installs Node, the netcode service, a deploy watcher and an idle watchdog.
# Code and settings arrive through instance metadata (see push.sh), so no SSH is needed:
#   netcode-bundle   base64 tar.gz of the prototype
#   netcode-env      NETCODE_* settings, one per line
#   netcode-version  changes on every push; the watcher redeploys when it changes
#   netcode-idle-min stop the VM after this many minutes without players (0 = never)
set -euo pipefail
NODE_VERSION=v24.23.0
MD=http://metadata.google.internal/computeMetadata/v1/instance/attributes
log() { echo "netcode-startup: $*" > /dev/console; echo "netcode-startup: $*"; }

if [ "$(/usr/local/bin/node --version 2>/dev/null || true)" != "$NODE_VERSION" ]; then
  log "installing node $NODE_VERSION"
  command -v xz >/dev/null || (apt-get update -q && apt-get install -yq xz-utils)
  cd /tmp
  curl -fsSLO "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-linux-x64.tar.xz"
  curl -fsSLO "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt"
  grep " node-$NODE_VERSION-linux-x64.tar.xz\$" SHASUMS256.txt | sha256sum -c -
  tar -xJf "node-$NODE_VERSION-linux-x64.tar.xz" -C /usr/local --strip-components=1
fi
id netcode >/dev/null 2>&1 || useradd --system --home /opt/netcode --shell /usr/sbin/nologin netcode
mkdir -p /opt/netcode/releases

cat > /usr/local/bin/netcode-deploy <<'SH'
#!/bin/bash
# Fetch the bundle and settings from metadata, install, switch, restart.
set -euo pipefail
MD=http://metadata.google.internal/computeMetadata/v1/instance/attributes
get() { curl -fsS -H 'Metadata-Flavor: Google' "$MD/$1"; }
VERSION=$(get netcode-version || true)
[ -n "$VERSION" ] || { echo "netcode-deploy: no bundle yet"; exit 0; }
DIR=/opt/netcode/releases/$VERSION
if [ ! -f "$DIR/.ok" ]; then
  rm -rf "$DIR" && mkdir -p "$DIR"
  get netcode-bundle | base64 -d | tar -xz -C "$DIR"
  (cd "$DIR" && /usr/local/bin/npm ci --omit=dev --no-audit --no-fund)
  touch "$DIR/.ok"
fi
get netcode-env > /etc/netcode.env || true
ln -sfn "$DIR" /opt/netcode/current
systemctl restart netcode
ls -1dt /opt/netcode/releases/* | tail -n +4 | xargs -r rm -rf   # keep the last 3
echo "netcode-deploy: running version $VERSION" > /dev/console
SH
chmod +x /usr/local/bin/netcode-deploy

cat > /usr/local/bin/netcode-watch <<'SH'
#!/bin/bash
# Long-poll the metadata server; redeploy whenever netcode-version changes.
MD=http://metadata.google.internal/computeMetadata/v1/instance/attributes/netcode-version
ETAG=NONE
while true; do
  HDRS=$(mktemp)
  if curl -fsS -D "$HDRS" -o /dev/null -H 'Metadata-Flavor: Google' "$MD?wait_for_change=true&timeout_sec=300&last_etag=$ETAG"; then
    NEW=$(grep -i '^etag:' "$HDRS" | tr -d '\r' | awk '{print $2}')
    if [ -n "$NEW" ] && [ "$NEW" != "$ETAG" ]; then
      [ "$ETAG" != NONE ] && /usr/local/bin/netcode-deploy
      ETAG=$NEW
    fi
  else
    sleep 5
  fi
  rm -f "$HDRS"
done
SH
chmod +x /usr/local/bin/netcode-watch

cat > /usr/local/bin/netcode-idle <<'SH'
#!/bin/bash
# Stop the VM (no CPU charges while stopped) after N idle minutes without players.
MIN=$(curl -fsS -H 'Metadata-Flavor: Google' http://metadata.google.internal/computeMetadata/v1/instance/attributes/netcode-idle-min || echo 60)
[ "$MIN" -gt 0 ] 2>/dev/null || exit 0
UP=$(cut -d. -f1 /proc/uptime)
[ "$UP" -gt $((MIN * 60)) ] || exit 0        # never right after boot
IDLE=$(curl -fsS --max-time 3 http://127.0.0.1:${NETCODE_PORT:-80}/healthz | sed -n 's/.*"idleSec":\([0-9]*\).*/\1/p')
if [ -n "$IDLE" ] && [ "$IDLE" -gt $((MIN * 60)) ]; then
  echo "netcode-idle: no players for $IDLE s, stopping the VM" > /dev/console
  systemctl poweroff
fi
SH
chmod +x /usr/local/bin/netcode-idle

cat > /etc/systemd/system/netcode.service <<'UNIT'
[Unit]
Description=Netcode live prototype
After=network-online.target
Wants=network-online.target
[Service]
User=netcode
WorkingDirectory=/opt/netcode/current
EnvironmentFile=-/etc/netcode.env
ExecStart=/usr/local/bin/node live/server.mjs
AmbientCapabilities=CAP_NET_BIND_SERVICE
Restart=always
RestartSec=2
StandardOutput=journal+console
StandardError=journal+console
[Install]
WantedBy=multi-user.target
UNIT

cat > /etc/systemd/system/netcode-watch.service <<'UNIT'
[Unit]
Description=Redeploy netcode when metadata changes
After=network-online.target
[Service]
ExecStart=/usr/local/bin/netcode-watch
Restart=always
[Install]
WantedBy=multi-user.target
UNIT

cat > /etc/systemd/system/netcode-idle.service <<'UNIT'
[Unit]
Description=Stop the VM when nobody plays
[Service]
Type=oneshot
EnvironmentFile=-/etc/netcode.env
ExecStart=/usr/local/bin/netcode-idle
UNIT
cat > /etc/systemd/system/netcode-idle.timer <<'UNIT'
[Unit]
Description=Check for idle every 5 minutes
[Timer]
OnBootSec=10min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
/usr/local/bin/netcode-deploy || log "deploy failed"
systemctl enable --now netcode-watch.service netcode-idle.timer
systemctl enable netcode.service
log "ready"
