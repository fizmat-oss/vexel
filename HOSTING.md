# Hosting Vexel for customers

People who do not want to install anything can pay you and use Vexel in their browser. Each customer gets their **own private Vexel** on your server: their own data, their own secret link, their own address (`anna.your-domain.com`). Customers cannot reach each other.

> Only want Vexel on a server for **yourself**? Use the shorter [Oracle Cloud guide](deploy/oracle/ORACLE_GUIDE.md).

## 1. What you need

| | |
|---|---|
| **A server** | Ubuntu 24.04. Making videos is heavy: plan about 2 CPU cores and 3 GB of memory for each customer who makes videos at the same time, and 20 GB of disk or more for each customer. |
| **A domain** | Any domain. In its DNS settings add a record: type **A**, name **`*`**, value = the IP address of your server. |
| **Open ports** | 80 and 443 (web) and 22 (your own access). Nothing else. |
| **A way to be paid** | See [step 4](#4-getting-paid). |

## 2. Set up the server (once)

```bash
sudo apt install -y git
git clone https://github.com/fizmat-oss/clipnaut0.git vexel
cd vexel
sudo bash hosting/setup.sh your-domain.com
```

It installs Docker and Caddy (which gets the HTTPS certificates by itself), makes a closed network and builds Vexel. It takes about 10 minutes.

Optional: `sudo nano hosting/.env` sets how much memory and CPU each customer may use, and one Groq key for fast speech-to-text. The change is used after `sudo bash hosting/customer.sh update`.

## 3. Customers

| What happened | Command |
|---|---|
| Someone paid | `sudo bash hosting/customer.sh add anna` prints their private link. Send it to them. |
| They lost the link | `sudo bash hosting/customer.sh link anna` |
| Their subscription ended | `sudo bash hosting/customer.sh pause anna` stops it and keeps the data |
| They paid again | `sudo bash hosting/customer.sh resume anna` |
| They want their data deleted | `sudo bash hosting/customer.sh delete anna` asks first; it cannot be undone |
| See everyone | `sudo bash hosting/customer.sh list` |
| A new Vexel version | `git pull`, then `sudo bash hosting/customer.sh update` |

The link **is** the key: whoever has it can use that Vexel. Use a nickname and not a full name: web addresses with HTTPS are listed publicly.

## 4. Getting paid

Vexel has **no payment system built in yet**. Today it works by hand: the customer pays you, you run `add`. Every month you look who paid and run `pause` for those who did not.

Any service that takes subscriptions works, for example a payment link. Check first that it pays out **in your country**, because not all of them do.

## 5. What works differently in the browser version

- **AI key:** each customer adds their own key in Settings, as on a PC.
- **YouTube posting:** each customer adds their own Google client. The redirect address to copy is shown in their Settings.
- **TikTok:** only through Zernio. The browser extension talks to a Vexel on the same computer.
- **Voices:** Microsoft Edge's online voices replace VoiceStudio; voice cloning is not available.
- **YouTube links:** YouTube often blocks downloads from servers. Uploading the video file always works.

## 6. Before you take money

- **Rights:** `edge-tts` uses a Microsoft service that is not officially offered to other programs. For a paid product, a voice service with a licence is safer. Read the terms of every AI service you use too.
- **Copyright:** say in your terms that customers may only upload or clip videos they own or may reuse.
- **Privacy:** you now hold other people's keys, sign-ins and videos. Write a privacy policy and terms, keep the server updated (`sudo apt upgrade`), and delete the data of people who ask.
- **Backups:** the data is in the Docker volumes `vexel-NAME`. Nothing copies them off the server for you.
- **Disk:** there is no limit per customer, so watch it with `df -h`.

## If something breaks

| Problem | Look here |
|---|---|
| The page does not open | Does `anna.your-domain.com` point to the server (`ping`)? Are ports 80 and 443 open? Then `journalctl -u caddy -n 50` |
| "This Vexel is paused or restarting" | `sudo bash hosting/customer.sh list`, then `docker logs vexel-anna` |
| Something inside Vexel fails | `docker exec vexel-anna node server/doctor.js` |
