#!/usr/bin/env python3
"""
Lightweight VoiceStudio-compatible HTTP server for Linux / Oracle Cloud.
Listens on 127.0.0.1:3900 and provides:
  - GET  /health
  - GET  /profiles
  - POST /v1/audio/transcriptions  (Groq free Whisper API if GROQ_API_KEY is set, else local faster-whisper)
  - POST /generate                 (free Microsoft Edge neural voices via edge-tts -> WAV)
"""

import asyncio
import email.parser
import email.policy
import importlib.util
import json
import os
import re
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
import wave
from http.server import BaseHTTPRequestHandler, HTTPServer
from socketserver import ThreadingMixIn

HOST = os.environ.get("VOICE_BRIDGE_HOST", "127.0.0.1")
PORT = int(os.environ.get("VOICE_BRIDGE_PORT", "3900"))
GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "").strip()
GROQ_MODEL = os.environ.get("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo")
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "small")

_whisper_lock = threading.Lock()
_whisper_model = None
_has_faster_whisper = importlib.util.find_spec("faster_whisper") is not None
_has_edge_tts = importlib.util.find_spec("edge_tts") is not None


def get_whisper():
    global _whisper_model
    if _whisper_model is None:
        from faster_whisper import WhisperModel  # type: ignore
        threads = max(1, min(4, os.cpu_count() or 2))
        _whisper_model = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8", cpu_threads=threads)
    return _whisper_model


def parse_multipart(content_type: str, body: bytes):
    """Parse multipart/form-data without deprecated cgi module (works on Python 3.10-3.14+)."""
    header = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8")
    msg = email.parser.BytesParser(policy=email.policy.default).parsebytes(header + body)
    fields = {}
    files = {}
    if not msg.is_multipart():
        return fields, files
    for part in msg.iter_parts():
        cd = part.get("Content-Disposition", "")
        if "form-data" not in cd:
            continue
        name = part.get_param("name", header="Content-Disposition")
        filename = part.get_param("filename", header="Content-Disposition")
        payload = part.get_payload(decode=True) or b""
        if not name:
            continue
        if filename is not None:
            files[name] = {
                "filename": filename,
                "content_type": part.get_content_type(),
                "data": payload,
            }
        else:
            fields[name] = payload.decode("utf-8", errors="replace")
    return fields, files


def encode_multipart(fields: dict, files: dict):
    boundary = f"----vexel{uuid.uuid4().hex}"
    chunks = []
    for k, v in fields.items():
        if v is None:
            continue
        values = v if isinstance(v, list) else [v]
        for val in values:
            chunks.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n".encode("utf-8"))
            chunks.append(str(val).encode("utf-8"))
            chunks.append(b"\r\n")
    for k, f in files.items():
        fname = f.get("filename", "audio.mp3")
        ctype = f.get("content_type", "audio/mpeg")
        chunks.append(
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"; filename=\"{fname}\"\r\n"
            f"Content-Type: {ctype}\r\n\r\n".encode("utf-8")
        )
        chunks.append(f["data"])
        chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def transcribe_groq(audio_bytes: bytes, filename: str, language: str):
    fields = {
        "model": GROQ_MODEL,
        "response_format": "verbose_json",
        "timestamp_granularities[]": ["word", "segment"],
    }
    lang = (language or "").strip().lower()
    if lang and lang != "auto" and re.fullmatch(r"[a-z]{2}", lang):
        fields["language"] = lang
    body, ctype = encode_multipart(
        fields,
        {"file": {"filename": filename or "audio.mp3", "content_type": "audio/mpeg", "data": audio_bytes}},
    )
    req = urllib.request.Request(
        "https://api.groq.com/openai/v1/audio/transcriptions",
        data=body,
        headers={
            "Authorization": f"Bearer {GROQ_API_KEY}",
            "Content-Type": ctype,
            "User-Agent": "Vexel-Cloud-Voice/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"Groq Whisper HTTP {e.code}: {detail}")


def transcribe_local(audio_bytes: bytes, language: str):
    if not _has_faster_whisper:
        raise RuntimeError(
            "asr_model_missing: Set GROQ_API_KEY in /etc/vexel.env (free at console.groq.com) "
            "or install faster-whisper in ~/.vexel-voice-venv."
        )
    lang = (language or "").strip().lower()
    if not lang or lang == "auto" or not re.fullmatch(r"[a-z]{2}", lang):
        lang = None
    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf:
        tf.write(audio_bytes)
        tmp_path = tf.name
    try:
        with _whisper_lock:
            model = get_whisper()
            segs, info = model.transcribe(tmp_path, language=lang, word_timestamps=True, vad_filter=True)
            segments = []
            words = []
            for s in segs:
                text = (s.text or "").strip()
                if text:
                    segments.append({"start": round(float(s.start), 3), "end": round(float(s.end), 3), "text": text})
                for w in (s.words or []):
                    wt = (w.word or "").strip()
                    if wt:
                        words.append({"word": wt, "start": round(float(w.start), 3), "end": round(float(w.end), 3)})
            return {"language": getattr(info, "language", lang or "en"), "segments": segments, "words": words}
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def detect_lang_from_text(text: str) -> str:
    if re.search(r"[\u0530-\u058F]", text):
        return "hy"
    if re.search(r"[\u0400-\u04FF]", text):
        return "ru"
    if re.search(r"[\u0600-\u06FF]", text):
        return "ar"
    if re.search(r"[\u3040-\u30FF]", text):
        return "ja"
    if re.search(r"[\uAC00-\uD7AF]", text):
        return "ko"
    if re.search(r"[\u4E00-\u9FFF]", text):
        return "zh"
    return "en"


VOICE_MAP = {
    "en": {
        "deep": "en-US-ChristopherNeural",
        "man": "en-US-GuyNeural",
        "woman": "en-US-JennyNeural",
        "british": "en-GB-RyanNeural",
        "briton": "en-GB-SoniaNeural",
    },
    "ru": {"male": "ru-RU-DmitryNeural", "female": "ru-RU-SvetlanaNeural"},
    "hy": {"male": "hy-AM-HaykNeural", "female": "hy-AM-AnahitNeural"},
    "es": {"male": "es-MX-JorgeNeural", "female": "es-ES-ElviraNeural"},
    "fr": {"male": "fr-FR-HenriNeural", "female": "fr-FR-DeniseNeural"},
    "de": {"male": "de-DE-ConradNeural", "female": "de-DE-KatjaNeural"},
    "pt": {"male": "pt-BR-AntonioNeural", "female": "pt-BR-FranciscaNeural"},
    "it": {"male": "it-IT-DiegoNeural", "female": "it-IT-ElsaNeural"},
    "tr": {"male": "tr-TR-AhmetNeural", "female": "tr-TR-EmelNeural"},
    "uk": {"male": "uk-UA-OstapNeural", "female": "uk-UA-PolinaNeural"},
    "ar": {"male": "ar-SA-HamedNeural", "female": "ar-SA-ZariyahNeural"},
    "hi": {"male": "hi-IN-MadhurNeural", "female": "hi-IN-SwaraNeural"},
    "ja": {"male": "ja-JP-KeitaNeural", "female": "ja-JP-NanamiNeural"},
    "ko": {"male": "ko-KR-InJoonNeural", "female": "ko-KR-SunHiNeural"},
    "zh": {"male": "zh-CN-YunxiNeural", "female": "zh-CN-XiaoxiaoNeural"},
}


def pick_voice(language: str, instruct: str, text: str) -> str:
    lang = (language or "").strip().lower()[:2]
    if not lang or lang == "au":
        lang = detect_lang_from_text(text)
    ins = (instruct or "").lower()
    female = "female" in ins or "woman" in ins
    if lang == "en":
        if "british" in ins:
            return VOICE_MAP["en"]["briton" if female else "british"]
        if female:
            return VOICE_MAP["en"]["woman"]
        if "low" in ins or "deep" in ins:
            return VOICE_MAP["en"]["deep"]
        return VOICE_MAP["en"]["man"]
    pair = VOICE_MAP.get(lang, VOICE_MAP["en"])
    if "female" in pair and "male" in pair:
        return pair["female" if female else "male"]
    return VOICE_MAP["en"]["woman" if female else "man"]


def synthesize_wav(text: str, language: str, instruct: str, speed: float):
    if not _has_edge_tts:
        raise RuntimeError("edge-tts is not installed in ~/.vexel-voice-venv")
    import edge_tts  # type: ignore
    voice = pick_voice(language, instruct, text)
    pct = max(-50, min(50, int(round((speed - 1.0) * 100))))
    rate = f"{pct:+d}%"
    t0 = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="vexel-tts-") as tmp:
        mp3_path = os.path.join(tmp, "out.mp3")
        wav_path = os.path.join(tmp, "out.wav")
        asyncio.run(edge_tts.Communicate(text=text, voice=voice, rate=rate).save(mp3_path))
        proc = subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", mp3_path, "-ar", "48000", "-ac", "1", wav_path],
            capture_output=True,
            text=True,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"ffmpeg wav conversion failed: {proc.stderr.strip()[:200]}")
        with wave.open(wav_path, "rb") as wf:
            duration = wf.getnframes() / float(wf.getframerate() or 48000)
        with open(wav_path, "rb") as f:
            wav_bytes = f.read()
    return wav_bytes, duration, time.monotonic() - t0


class ThreadingHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print(f"[voice-bridge] {self.address_string()} - {fmt % args}", flush=True)

    def send_json(self, code: int, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            stt = "groq" if GROQ_API_KEY else ("faster-whisper" if _has_faster_whisper else "none")
            return self.send_json(200, {"ok": True, "engine": "vexel-cloud-voice", "stt": stt, "tts": "edge-tts" if _has_edge_tts else "none"})
        if self.path == "/profiles":
            return self.send_json(200, [])
        return self.send_json(404, {"detail": "Not found"})

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length > 0 else b""
        ctype = self.headers.get("Content-Type", "")
        fields, files = parse_multipart(ctype, body) if "multipart/form-data" in ctype else ({}, {})

        if self.path.startswith("/v1/audio/transcriptions"):
            f = files.get("file")
            if not f or not f.get("data"):
                return self.send_json(400, {"detail": "Missing audio file"})
            try:
                if GROQ_API_KEY:
                    try:
                        res = transcribe_groq(f["data"], f.get("filename", "audio.mp3"), fields.get("language", ""))
                        return self.send_json(200, res)
                    except Exception as e:
                        if _has_faster_whisper:
                            print(f"[voice-bridge] Groq failed ({e}); falling back to local faster-whisper", flush=True)
                        else:
                            raise
                res = transcribe_local(f["data"], fields.get("language", ""))
                return self.send_json(200, res)
            except Exception as e:
                code = 503 if "asr_model_missing" in str(e) else 502
                return self.send_json(code, {"detail": str(e)})

        if self.path.startswith("/generate"):
            text = (fields.get("text") or "").strip()
            if not text:
                return self.send_json(400, {"detail": "Missing text"})
            try:
                speed = float(fields.get("speed") or 1.0)
            except ValueError:
                speed = 1.0
            try:
                wav_bytes, duration, gen_s = synthesize_wav(
                    text,
                    fields.get("language", "en"),
                    fields.get("instruct", ""),
                    speed,
                )
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Length", str(len(wav_bytes)))
                self.send_header("X-Audio-Duration", f"{duration:.2f}")
                self.send_header("X-Gen-Time", f"{gen_s:.2f}")
                self.end_headers()
                self.wfile.write(wav_bytes)
                return
            except Exception as e:
                return self.send_json(502, {"detail": str(e)})

        return self.send_json(404, {"detail": "Not found"})


if __name__ == "__main__":
    stt_mode = "groq" if GROQ_API_KEY else ("faster-whisper" if _has_faster_whisper else "NONE (set GROQ_API_KEY)")
    print(f"[voice-bridge] Listening on http://{HOST}:{PORT} (STT={stt_mode}, TTS={'edge-tts' if _has_edge_tts else 'NONE'})", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
