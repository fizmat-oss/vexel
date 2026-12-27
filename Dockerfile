# Vexel with everything it needs (FFmpeg, yt-dlp, voices, speech-to-text), for Docker on any system and for hosting.
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates espeak-ng ffmpeg procps python3-venv \
 && rm -rf /var/lib/apt/lists/* \
 && python3 -m venv /opt/tools \
 && /opt/tools/bin/pip install --no-cache-dir "yt-dlp[default]" edge-tts faster-whisper \
 && mkdir /app /data && chown node:node /app /data
ENV PATH=/opt/tools/bin:$PATH NODE_ENV=production CLIPNAUT_HOME=/data HF_HOME=/data/models \
    VOICESTUDIO_URL=http://127.0.0.1:3900 VEXEL_PUBLIC_URL=http://localhost:5174
WORKDIR /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY --chown=node:node . .
RUN npm run build
VOLUME /data
EXPOSE 5174
CMD ["sh", "-c", "(while :; do python deploy/oracle/voice-bridge.py; sleep 3; done) & exec node server/main.js"]
