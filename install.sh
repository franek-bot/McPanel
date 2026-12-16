#!/bin/sh
# McPanel jako usluga na Linuksie (Ubuntu/Debian): sudo sh install.sh
set -e
[ "$(id -u)" = 0 ] || { echo "Uruchom tak: sudo sh install.sh"; exit 1; }
cd "$(dirname "$0")"
command -v node >/dev/null || { apt-get update; apt-get install -y nodejs; }
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 18 || (a === 18 && b >= 15) ? 0 : 1)' || { echo "Potrzebny Node.js 18.15 lub nowszy"; exit 1; }
cat > /etc/systemd/system/mcpanel.service <<UNIT
[Unit]
Description=McPanel
After=network.target

[Service]
User=${SUDO_USER:-root}
WorkingDirectory=$(pwd)
ExecStart=$(command -v node) panel.js
Environment=MCPANEL_LOOP=1
KillMode=mixed
TimeoutStopSec=300
Restart=on-failure

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now mcpanel
echo "Gotowe. Panel: http://localhost:8080  (logi: journalctl -u mcpanel -f)"
