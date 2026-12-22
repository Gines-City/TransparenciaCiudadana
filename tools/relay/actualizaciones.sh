#!/bin/sh
# On the relay's machine (Debian, unattended-upgrades already on), once, with sudo: cloudflared is
# not from Debian, so it is not updated by itself. This adds it to the nightly updates and
# restarts the tunnel when its program changes (the package does not).
# Undo: delete the three files below and run `systemctl daemon-reload`.
set -e
cat > /etc/apt/apt.conf.d/52transparencia-cloudflared <<'CONF'
Unattended-Upgrade::Origins-Pattern { "origin=cloudflared"; };
CONF
cat > /etc/systemd/system/sede-relay-tunnel-nuevo.path <<'UNIT'
[Unit]
Description=Transparencia: vigila si cambia el programa del túnel
[Path]
PathChanged=/usr/bin/cloudflared
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/sede-relay-tunnel-nuevo.service <<'UNIT'
[Unit]
Description=Transparencia: reinicia el túnel con el programa nuevo
[Service]
Type=oneshot
ExecStartPre=/bin/sleep 20
ExecStart=/usr/bin/systemctl try-restart sede-relay-tunnel.service
UNIT
systemctl daemon-reload
systemctl enable --now sede-relay-tunnel-nuevo.path
apt-get update -qq
unattended-upgrade
sleep 40
echo "Instalado: $(/usr/bin/cloudflared --version)"
echo "Túnel: $(systemctl is-active sede-relay-tunnel), HTTP $(curl -s -m 10 -o /dev/null -w '%{http_code}' https://sede-relay.gines.city/) (401 es lo correcto)"
