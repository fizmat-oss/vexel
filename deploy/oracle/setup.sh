#!/usr/bin/env bash
set -euo pipefail

# One-command installer for Vexel on Oracle Cloud Always Free (Ubuntu 22.04/24.04 ARM64 or x86_64).
# Run as your normal user (e.g. `ubuntu`), NOT as root:
#   bash deploy/oracle/setup.sh

if [[ "$(id -u)" -eq 0 ]]; then
  echo "Run this as your normal user (e.g. ubuntu), not root."
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
USER_NAME="$(whoami)"
HOME_DIR="$HOME"
ARCH="$(uname -m)"

echo "==> Installing Vexel in ${APP_DIR} (arch: ${ARCH}, user: ${USER_NAME})"

echo "==> 1/7 Installing system packages (ffmpeg, python3, git, curl, openssh)..."
sudo apt-get update -y
sudo apt-get install -y ffmpeg git curl python3 python3-venv python3-pip ca-certificates unzip openssh-client

echo "==> 2/7 Checking Node.js 22..."
NODE_MAJOR="$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || echo 0)"
if [[ "${NODE_MAJOR}" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "    Node: $(node -v), npm: $(npm -v)"

echo "==> 3/7 Installing latest yt-dlp..."
if [[ "${ARCH}" == "aarch64" || "${ARCH}" == "arm64" ]]; then
  YTDLP_BIN="yt-dlp_linux_aarch64"
else
  YTDLP_BIN="yt-dlp_linux"
fi
sudo curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/${YTDLP_BIN}" -o /usr/local/bin/yt-dlp
sudo chmod a+rx /usr/local/bin/yt-dlp
echo "    yt-dlp: $(yt-dlp --version)"

echo "==> 4/7 Installing cloudflared (fast free HTTPS tunnel)..."
if ! command -v cloudflared >/dev/null 2>&1; then
  if [[ "${ARCH}" == "aarch64" || "${ARCH}" == "arm64" ]]; then
    CF_BIN="cloudflared-linux-arm64"
  else
    CF_BIN="cloudflared-linux-amd64"
  fi
  sudo curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/${CF_BIN}" -o /usr/local/bin/cloudflared
  sudo chmod a+rx /usr/local/bin/cloudflared
fi
echo "    cloudflared: $(cloudflared --version | head -n1)"

echo "==> 5/7 Setting up Linux Voice Bridge (Edge TTS + Groq/local Whisper)..."
VENV_DIR="${HOME_DIR}/.vexel-voice-venv"
python3 -m venv "${VENV_DIR}"
"${VENV_DIR}/bin/pip" install --upgrade pip wheel >/dev/null
"${VENV_DIR}/bin/pip" install edge-tts
echo "    Installing optional local faster-whisper fallback (for when GROQ_API_KEY is not set)..."
"${VENV_DIR}/bin/pip" install faster-whisper || echo "    [Note] faster-whisper skipped; add GROQ_API_KEY to /etc/vexel.env for instant free Whisper."

echo "==> 6/7 Installing Vexel npm dependencies and building web UI..."
cd "${APP_DIR}"
npm install --no-audit --no-fund
npm run build

echo "==> 7/7 Creating /etc/vexel.env and systemd services (24/7 auto-start)..."
ENV_FILE="/etc/vexel.env"
DATA_DIR="${HOME_DIR}/.vexel"
if [[ -d "${HOME_DIR}/.clipnaut" && ! -e "${DATA_DIR}" ]]; then ln -s .clipnaut "${DATA_DIR}"; fi # a server from before the new name
if [[ ! -f "${ENV_FILE}" ]]; then
  sudo tee "${ENV_FILE}" >/dev/null <<EOF
# Vexel Oracle Cloud environment
VEXEL_HOME=${DATA_DIR}
VEXEL_REMOTE=on
VOICESTUDIO_URL=http://127.0.0.1:3900

# Optional (RECOMMENDED): free Groq API key from https://console.groq.com
# Gives 1-second Whisper transcription (2 hours audio/day free, 0% CPU).
# Leave empty to use local faster-whisper on Oracle's ARM CPUs.
GROQ_API_KEY=
WHISPER_MODEL=small
EOF
  sudo chown "${USER_NAME}:${USER_NAME}" "${ENV_FILE}"
  sudo chmod 600 "${ENV_FILE}"
fi

sudo tee /etc/systemd/system/vexel-voice.service >/dev/null <<EOF
[Unit]
Description=Vexel Cloud Voice Bridge (Edge TTS + Whisper)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${USER_NAME}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${VENV_DIR}/bin/python ${APP_DIR}/deploy/oracle/voice-bridge.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sudo tee /etc/systemd/system/vexel.service >/dev/null <<EOF
[Unit]
Description=Vexel AI Creator OS
After=network-online.target vexel-voice.service
Wants=network-online.target vexel-voice.service

[Service]
Type=simple
User=${USER_NAME}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
Environment=NODE_ENV=production
ExecStart=$(command -v node) ${APP_DIR}/server/main.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now vexel-voice.service
sudo systemctl enable --now vexel.service

echo ""
echo "==> Waiting for Vexel tunnel link..."
REMOTE_JSON="${DATA_DIR}/remote.json"
LINK=""
for _ in $(seq 1 25); do
  if [[ -f "${REMOTE_JSON}" ]]; then
    LINK="$(node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('${REMOTE_JSON}','utf8'));if(r.url&&r.key)console.log(r.url+'/?key='+r.key);" 2>/dev/null || true)"
    if [[ -n "${LINK}" ]]; then
      break
    fi
  fi
  sleep 1
done

echo ""
echo "================================================================"
echo "  VEXEL IS RUNNING 24/7 ON ORACLE CLOUD!"
echo "================================================================"
if [[ -n "${LINK}" ]]; then
  echo "  Open Vexel from your browser or phone:"
  echo "  ${LINK}"
else
  echo "  Tunnel is still starting. Get your link in a few seconds with:"
  echo "  journalctl -u vexel -n 40 --no-pager | grep 'Vexel remote link'"
fi
echo ""
echo "  Useful commands:"
echo "    sudo systemctl status vexel vexel-voice"
echo "    journalctl -u vexel -f"
echo "    nano /etc/vexel.env   (add GROQ_API_KEY, then: sudo systemctl restart vexel-voice)"
echo "================================================================"
