#!/usr/bin/env bash
# Turns a fresh Ubuntu 24.04 server into a Vexel host. Run once:  sudo bash hosting/setup.sh your-domain.com
# Before it: point the DNS record  *.your-domain.com  (type A) to this server and open ports 80 and 443.
set -euo pipefail
cd "$(dirname "$0")"
domain="${1:-}"
[[ $EUID -eq 0 ]] || { echo "Run it with sudo."; exit 1; }
[[ "$domain" =~ ^[a-z0-9.-]+$ ]] || { echo "Usage: sudo bash hosting/setup.sh your-domain.com"; exit 1; }

echo "==> Installing Docker and Caddy (HTTPS)"
apt-get update -q
command -v docker >/dev/null || apt-get install -y -q docker.io
command -v caddy >/dev/null || apt-get install -y -q caddy

if [[ ! -f .env ]]; then
  printf 'VEXEL_DOMAIN=%s\n# Optional: one Groq key for the fast speech-to-text of all customers\nGROQ_API_KEY=\n# Each customer may use at most this much of the server\nVEXEL_MEMORY=3g\nVEXEL_CPUS=2\n' "$domain" > .env
  chmod 600 .env
fi

echo "==> A closed network: customers cannot reach each other, this server's private network or its cloud keys"
docker network inspect vexel >/dev/null 2>&1 || docker network create \
  -o com.docker.network.bridge.name=vexel0 -o com.docker.network.bridge.enable_icc=false vexel >/dev/null
cat > /usr/local/sbin/vexel-firewall <<'F'
#!/bin/sh
for net in 10.0.0.0/8 100.64.0.0/10 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16; do
  iptables -C DOCKER-USER -i vexel0 -d "$net" -j DROP 2>/dev/null || iptables -I DOCKER-USER -i vexel0 -d "$net" -j DROP
done
F
chmod 755 /usr/local/sbin/vexel-firewall
cat > /etc/systemd/system/vexel-firewall.service <<'F'
[Unit]
Description=Keep Vexel customers out of private networks
After=docker.service
Requires=docker.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/vexel-firewall
[Install]
WantedBy=multi-user.target
F
systemctl daemon-reload
systemctl enable vexel-firewall >/dev/null
systemctl restart vexel-firewall

mkdir -p /etc/caddy/vexel
grep -q '/etc/caddy/vexel/' /etc/caddy/Caddyfile 2>/dev/null || printf '\nimport /etc/caddy/vexel/*.caddy\n' >> /etc/caddy/Caddyfile

echo "==> Building Vexel (a few minutes)"
docker build -q -t vexel ..
echo "Ready. Add a customer:  sudo bash hosting/customer.sh add anna"
