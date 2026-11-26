"""Renders one hype line and one calm line in several Kokoro voices, plus an index page.
    assets-src/vendor/tts-venv/bin/python tools/audio/audition.py   → /audio/audition/index.html"""
import os, subprocess, tempfile
import soundfile as sf
from kokoro_onnx import Kokoro

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
VENDOR = os.path.join(ROOT, "assets-src", "vendor", "kokoro")
OUT = os.path.join(ROOT, "app", "public", "audio", "audition")
os.makedirs(OUT, exist_ok=True)
k = Kokoro(os.path.join(VENDOR, "kokoro-v1.0.onnx"), os.path.join(VENDOR, "voices-v1.0.bin"))

HYPE = "Down goes Bjorn! Straight through the floor! What a moment here in the Jumble Dome!"
CALM = "Right now every pick is encrypted. The chain is working out who's on a trapdoor, without ever seeing the floor."
LEAD = [("am_puck", "en-us"), ("am_michael", "en-us"), ("am_fenrir", "en-us"), ("am_eric", "en-us"), ("am_liam", "en-us"), ("bm_george", "en-gb"), ("bm_fable", "en-gb"), ("bm_lewis", "en-gb"), ("af_bella", "en-us")]
CO = [("af_heart", "en-us"), ("af_bella", "en-us"), ("af_nicole", "en-us"), ("bf_emma", "en-gb"), ("bf_isabella", "en-gb"), ("am_michael", "en-us")]

def render(text, voice, lang, speed, name):
    s, sr = k.create(text, voice=voice, speed=speed, lang=lang)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as t:
        sf.write(t.name, s, sr)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", t.name, "-af", "loudnorm=I=-16:TP=-1.5", "-ar", "44100", "-ac", "1", "-b:a", "96k", os.path.join(OUT, name)], check=True)
    os.unlink(t.name)

rows = []
for v, lang in LEAD:
    render(HYPE, v, lang, 1.18, f"lead_{v}.mp3"); rows.append(("Lead (hype)", v, f"lead_{v}.mp3"))
for v, lang in CO:
    render(CALM, v, lang, 1.02, f"co_{v}.mp3"); rows.append(("Co-commentator (calm)", v, f"co_{v}.mp3"))
html = """<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Voice audition</title>
<style>body{font:16px system-ui;background:#0b0c10;color:#e8ecf4;max-width:720px;margin:40px auto;padding:0 16px}h1{font-size:22px}h2{font-size:15px;color:#ffd34d;margin-top:28px;text-transform:uppercase;letter-spacing:.1em}
.row{display:flex;align-items:center;gap:14px;margin:8px 0}.row code{width:120px;color:#7fdcff}audio{flex:1}p{color:#9aa3b5}</style>
<h1>Jumble Games: commentary voice audition</h1><p>Generated locally with Kokoro (open source). Pick one lead and one co-commentator.</p>"""
last = None
for group, v, f in rows:
    if group != last:
        html += f"<h2>{group}</h2>"; last = group
    html += f'<div class=row><code>{v}</code><audio controls preload=none src="{f}"></audio></div>'
open(os.path.join(OUT, "index.html"), "w").write(html)
print("audition clips:", len(rows))
