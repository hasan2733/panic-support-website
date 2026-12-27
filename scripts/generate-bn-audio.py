#!/usr/bin/env python3
"""Regenerate pre-generated meditation/technique/learning MP3s (public/audio/).

Dev-time only (free edge-tts); the shipped site plays the MP3 files and
sends nothing anywhere at runtime. Natural-voice settings (2026-12-27):
  BN meditation  bn-BD-NabanitaNeural -10%/-2Hz, ellipsis pause shaping
  BN technique/learning bn-BD-NabanitaNeural -6%/-2Hz
  EN meditation  en-US-JennyNeural -8%/-2Hz, ellipsis pause shaping
All files loudness-normalized (~-16 LUFS, ffmpeg loudnorm), 32kbps mono,
stored base64 (.mp3.b64) because the repo push route is text-only; audio
is fetched on demand and excluded from the PWA precache.
Usage: pip install edge-tts && python3 scripts/generate-bn-audio.py jobs.json
jobs.json: [{"lang": "bn|en", "kind": "meditations|techniques|learning",
             "id": "...", "idx": 0, "text": "..."}]
Existing .mp3.b64 files are overwritten (full regeneration).
"""
import asyncio, base64, json, os, re, subprocess, sys
import edge_tts

def shape(text, kind):
    if kind != "meditations":
        return text
    return re.sub(r"([।.!?])\s+", r"\1 … ", text)

def params(job):
    if job.get("lang") == "en":
        return "en-US-JennyNeural", "-8%", "-2Hz"
    if job["kind"] == "meditations":
        return "bn-BD-NabanitaNeural", "-10%", "-2Hz"
    return "bn-BD-NabanitaNeural", "-6%", "-2Hz"

async def one(job, sem):
    lang = job.get("lang", "bn")
    out = f"public/audio/{lang}/{job['kind']}/{job['id']}/{job['idx']:02d}.mp3.b64"
    os.makedirs(os.path.dirname(out), exist_ok=True)
    raw, norm = out + ".raw.mp3", out + ".norm.mp3"
    voice, rate, pitch = params(job)
    async with sem:
        for attempt in range(5):
            try:
                await edge_tts.Communicate(
                    shape(job["text"], job["kind"]), voice,
                    rate=rate, pitch=pitch, proxy=os.environ.get("https_proxy"),
                ).save(raw)
                if os.path.getsize(raw) > 1000:
                    break
            except Exception as e:
                print("retry", out, e)
                await asyncio.sleep(2 + attempt * 3)
        else:
            raise RuntimeError(out)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", raw,
                    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                    "-ar", "24000", "-ac", "1", "-b:a", "32k", norm], check=True)
    with open(out, "w") as f:
        f.write(base64.encodebytes(open(norm, "rb").read()).decode())
    os.remove(raw); os.remove(norm)
    print(out)

async def main():
    jobs = json.load(open(sys.argv[1]))
    sem = asyncio.Semaphore(6)
    await asyncio.gather(*(one(j, sem) for j in jobs))

if __name__ == "__main__":
    asyncio.run(main())
