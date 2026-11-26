"""
Generates the commentary voice files with Kokoro (open-source TTS, Apache-2.0), then
gives them a broadcast-booth polish with ffmpeg.

    node tools/audio/voice_script.mjs                     # refresh tools/audio/lines.json
    assets-src/vendor/tts-venv/bin/python tools/audio/make_voice.py [--only key,key] [--force]

Voices are set in tools/audio/voices.json. Output: app/public/audio/vo/<key>.mp3 and
manifest.json (key -> seconds).
"""
import argparse
import json
import re
import os
import subprocess
import sys
import tempfile

import soundfile as sf
from kokoro_onnx import Kokoro

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
VENDOR = os.path.join(ROOT, "assets-src", "vendor", "kokoro")
OUT = os.path.join(ROOT, "app", "public", "audio", "vo")

ap = argparse.ArgumentParser()
ap.add_argument("--only", default="")
ap.add_argument("--force", action="store_true")
args = ap.parse_args()

lines = json.load(open(os.path.join(ROOT, "tools", "audio", "lines.json")))
voices = json.load(open(os.path.join(ROOT, "tools", "audio", "voices.json")))
only = set(filter(None, args.only.split(",")))
os.makedirs(OUT, exist_ok=True)

kokoro = Kokoro(os.path.join(VENDOR, "kokoro-v1.0.onnx"), os.path.join(VENDOR, "voices-v1.0.bin"))

manifest_path = os.path.join(OUT, "manifest.json")
manifest = {}
if os.path.exists(manifest_path):
    try:
        m = json.load(open(manifest_path))
        manifest = m if isinstance(m, dict) else {}
    except Exception:
        manifest = {}


def post_chain(hype: bool) -> str:
    # Trim silence at both ends, then a commentary-booth sound: tighter low end,
    # presence lift, firm compression, loudness-normalised. Hype lines get a touch
    # more pitch and drive.
    trim = (
        "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03,"
        "areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.08,areverse"
    )
    lift = "asetrate=24000*1.035,aresample=24000,atempo=1/1.035," if hype else ""
    tone = (
        "highpass=f=110,equalizer=f=2800:t=q:w=1.2:g=4,equalizer=f=220:t=q:w=1:g=-2,"
        f"acompressor=threshold=-22dB:ratio={'5' if hype else '3'}:attack=4:release=90:makeup=2,"
        "aecho=0.8:0.5:22:0.12,"
        "loudnorm=I=-15:TP=-1.5:LRA=7"
    )
    return f"{trim},{lift}{tone}"


done = 0
for line in lines:
    key = line["key"]
    if only and key not in only:
        continue
    mp3 = os.path.join(OUT, f"{key}.mp3")
    if os.path.exists(mp3) and key in manifest and not args.force:
        continue
    v = voices[line["who"]]
    speed = v["speed_hype"] if line["hype"] else v["speed"]
    # Captions shout in CAPS; the TTS would spell those out letter by letter.
    spoken = re.sub(r"\b[A-Z]{2,}\b", lambda m: m.group(0).capitalize(), line["text"])
    samples, sr = kokoro.create(spoken, voice=v["voice"], speed=speed, lang=v["lang"])
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        sf.write(tmp.name, samples, sr)
        wav = tmp.name
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-i", wav, "-af", post_chain(line["hype"]), "-ar", "44100", "-ac", "1", "-b:a", "96k", mp3],
        check=True,
    )
    os.unlink(wav)
    dur = float(
        subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", mp3],
            capture_output=True, text=True, check=True,
        ).stdout.strip()
    )
    manifest[key] = round(dur, 2)
    done += 1
    print(f"[voice] {key:22s} {dur:5.2f}s  {line['text'][:60]}", flush=True)

json.dump(dict(sorted(manifest.items())), open(manifest_path, "w"), indent=0)
print(f"[voice] generated {done}, manifest has {len(manifest)} lines", flush=True)
