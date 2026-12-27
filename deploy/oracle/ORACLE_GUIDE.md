# Run Vexel 24/7 on Oracle Cloud (Always Free)

This moves **all of Vexel** (Node.js, FFmpeg, yt-dlp, Whisper speech-to-text, narrator voices, and 24/7 automations) onto a **free Oracle Cloud Ubuntu server** so your PC uses **0% CPU, 0% RAM, and 0 GB disk**.

---

## Step 1: Create your free Oracle Cloud server

1. Sign up at **[cloud.oracle.com](https://cloud.oracle.com)** (Oracle asks for a card to verify identity, but charges **$0** if you stay inside *Always Free* limits).
2. In the Oracle Console, click **Compute → Instances → Create instance**:
   - **Name:** `vexel`
   - **Image:** **Canonical Ubuntu 24.04** (or 22.04)
   - **Shape:** Click *Change shape* → **Ampere (ARM)** → **`VM.Standard.A1.Flex`**
     - Set **OCPUs:** `2`
     - Set **Memory (RAM):** `12 GB`
     - *(Oracle halved the free ARM limit in 2026. More than 2 OCPUs / 12 GB is billed on Pay As You Go.)*
   - **Boot volume:** Tick *Specify a custom boot volume size* → **`150 GB`** (Always Free includes up to 200 GB total!).
   - **SSH keys:** Click **Save private key** (remember where you saved it, e.g. `C:\Users\YOU\Downloads\oracle.key`).
3. Click **Create**. Wait ~1 minute until the state turns green (**Running**), then copy the **Public IP address**.

> **Tip if Oracle says *"Out of host capacity"*:**
> Try picking a different Availability Domain (AD-1 / AD-2 / AD-3), or switch your account to **Pay As You Go** in Billing — Oracle still charges **$0.00/month** as long as you stay inside Always Free limits (≤ 2 Ampere OCPUs, ≤ 12 GB RAM, ≤ 200 GB boot volume, home region only).

*(You do NOT need to open any extra firewall ports! Vexel uses a secure Cloudflare HTTPS tunnel with your private 256-bit key.)*

---

## Step 2: Upload Vexel + your settings from your PC (1 command)

Open **PowerShell** inside your Vexel folder and run (replace `YOUR_ORACLE_IP` and the path to your saved `.key` file):

```powershell
.\deploy\oracle\sync-to-oracle.ps1 -ServerIp YOUR_ORACLE_IP -KeyPath "C:\Users\YOU\Downloads\oracle.key" -IncludeSettings
```

What `-IncludeSettings` copies:
- Your API keys (NVIDIA / Cloudflare / YouTube / Zernio / Telegram)
- Your connected YouTube channels & refresh tokens
- Your automations, presets, and agent settings
- *(It skips huge local video folders so the upload finishes in seconds.)*

---

## Step 3: Run the 1-command Oracle setup

Connect to your Oracle server and run the installer:

```powershell
ssh -i "C:\Users\YOU\Downloads\oracle.key" ubuntu@YOUR_ORACLE_IP
```

Once connected, run:

```bash
bash ~/vexel/deploy/oracle/setup.sh
```

This automatically installs:
- **Node.js 22**, **FFmpeg**, latest **yt-dlp**, **cloudflared**
- **Linux Voice Bridge** (`127.0.0.1:3900`): replaces heavy Windows VoiceStudio with free **Microsoft Edge neural voices (`edge-tts`)** + **Whisper** (Groq free API or local `faster-whisper` on Oracle's ARM CPUs)
- Two **24/7 systemd services** (`vexel-voice` and `vexel`) that auto-start on boot and auto-restart if anything crashes.

At the end, it prints your private locked **Vexel link** (and sends it to your Telegram bot if connected!). Open that link in your browser or phone — **your PC can now be completely off**.

---

## Step 4: Make Whisper instant (Recommended, Free)

By default, Oracle runs local `faster-whisper` on its 2 ARM CPUs (works free, no key needed). For **1-second transcription with 0% CPU**:

1. Get a free API key at **[console.groq.com](https://console.groq.com)** (2 hours of Whisper audio/day free).
2. On Oracle, run:
   ```bash
   nano /etc/vexel.env
   ```
   Paste your key after `GROQ_API_KEY=gsk_...`, save (`Ctrl+O`, `Enter`, `Ctrl+X`), then restart the voice bridge:
   ```bash
   sudo systemctl restart vexel-voice
   ```

---

## Step 5: Optional extras

### Connect a new YouTube channel later (Google OAuth)
Google OAuth redirects to `http://localhost:5173/api/youtube/callback`. Whenever you need to sign in to a brand-new YouTube channel, temporarily forward port 5173 from your PC:

```powershell
ssh -i "C:\Users\YOU\Downloads\oracle.key" -L 5173:localhost:5173 ubuntu@YOUR_ORACLE_IP
```
Open `http://localhost:5173` on your PC, connect the YouTube channel in Settings, then close the SSH window.

### Use your Google AI Pro storage (Google Drive) as extra disk
If you want to archive videos to your multi-TB Google Drive:
```bash
sudo apt-get install -y rclone
rclone config   # add Google Drive remote named "gdrive"
```

### TikTok auto-posting on Oracle
- **Easiest:** Use **Zernio** (2 free TikTok accounts in Vexel → Settings → TikTok) — works from Oracle with zero browser needed.
- **Full Firefox extension:** Because TikTok sometimes flags datacenter IPs, either keep TikTok posting via Zernio/phone upload, or install Firefox + `xvfb` on Oracle and log in via VNC.

---

## Useful Oracle commands

| What | Command |
|---|---|
| Check both services | `sudo systemctl status vexel vexel-voice` |
| Live Vexel logs | `journalctl -u vexel -f` |
| Get your private Vexel link | `journalctl -u vexel -n 50 --no-pager \| grep "Vexel remote link"` |
| Restart Vexel | `sudo systemctl restart vexel` |
| Update Vexel after editing on PC | Re-run `sync-to-oracle.ps1` on PC, then `cd ~/vexel && npm install && npm run build && sudo systemctl restart vexel` |
