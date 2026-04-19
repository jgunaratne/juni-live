import sys
import os
from pathlib import Path

# Load .env from the project root if present
_env_path = Path(__file__).parent / '.env'
if _env_path.exists():
    for _line in _env_path.read_text().splitlines():
        _line = _line.strip()
        if _line and not _line.startswith('#') and '=' in _line:
            _k, _v = _line.split('=', 1)
            os.environ.setdefault(_k.strip(), _v.strip())

COSYVOICE_DIR = os.environ['COSYVOICE_DIR']
sys.path.insert(0, COSYVOICE_DIR)
sys.path.insert(0, os.path.join(COSYVOICE_DIR, 'third_party', 'Matcha-TTS'))

import io
import json
import re
import base64
import tempfile
from concurrent.futures import ThreadPoolExecutor

import torch
import torchaudio
import whisper
import requests
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from typing import Optional

VOICES_DIR = Path(os.environ.get('VOICES_DIR', os.path.expanduser('~/Documents/voices')))
LM_STUDIO_URL = os.environ.get('LM_STUDIO_URL', 'http://localhost:1234/v1')
DEFAULT_SPK = os.environ.get('SPEAKER_ID', 'myvoice')
SYSTEM_PROMPT = (
    "You are Juni, a helpful voice assistant. "
    "Keep responses concise and conversational — no markdown, no bullet points, just natural speech."
)

# Sentence boundary: ends with . ! ? followed by whitespace or end, min 8 chars
_SENTENCE_RE = re.compile(r'^.{8,}?[.!?](?=\s|$)', re.DOTALL)

print("Loading Whisper (base)...")
stt = whisper.load_model("base")

print("Loading CosyVoice2...")
from cosyvoice.cli.cosyvoice import AutoModel
tts = AutoModel(model_dir=os.path.join(COSYVOICE_DIR, 'pretrained_models', 'CosyVoice2-0.5B'))

# Discover and register all voices in VOICES_DIR
def load_voices() -> dict:
    voices = {}
    for wav in sorted(VOICES_DIR.glob("*.wav")):
        txt = wav.with_suffix(".txt")
        if txt.exists():
            voices[wav.stem] = {"wav": str(wav), "txt": txt.read_text().strip()}
    return voices

print("Registering voices...")
VOICES = load_voices()
if not VOICES:
    raise RuntimeError(f"No voice pairs found in {VOICES_DIR}")
for name, v in VOICES.items():
    tts.add_zero_shot_spk(v["txt"], v["wav"], name)
    print(f"  registered: {name}")
tts.save_spkinfo()

active_speaker: str = DEFAULT_SPK if DEFAULT_SPK in VOICES else next(iter(VOICES))

# Thread pool for concurrent synthesis (keep workers = 1 to avoid GPU contention)
_synth_pool = ThreadPoolExecutor(max_workers=1)

# Cache LM Studio model ID so we don't round-trip on every request
_model_id: str | None = None

app = FastAPI()
conversation: list[dict] = [{"role": "system", "content": SYSTEM_PROMPT}]


def get_model_id() -> str:
    global _model_id
    if _model_id is None:
        try:
            r = requests.get(f"{LM_STUDIO_URL}/models", timeout=3)
            _model_id = r.json()["data"][0]["id"]
            print(f"LM Studio model: {_model_id}")
        except Exception:
            _model_id = "local-model"
    return _model_id


def transcribe(audio_path: str) -> str:
    result = stt.transcribe(audio_path)
    return result["text"].strip()


def synthesize(text: str, speaker: str) -> bytes:
    chunks = [r["tts_speech"] for _, r in enumerate(
        tts.inference_zero_shot(text, "", "", zero_shot_spk_id=speaker)
    )]
    audio = torch.cat(chunks, dim=-1)
    # Pad 600 ms silence — CosyVoice clips the tail
    silence = torch.zeros(1, int(tts.sample_rate * 0.6))
    audio = torch.cat([audio, silence], dim=-1)
    buf = io.BytesIO()
    torchaudio.save(buf, audio, tts.sample_rate, format="wav")
    return buf.getvalue()


def pop_sentence(buf: str) -> tuple[str, str]:
    """Extract the first complete sentence from buf. Returns (sentence, remainder)."""
    m = _SENTENCE_RE.match(buf.lstrip())
    if m:
        sentence = m.group().strip()
        remainder = buf.lstrip()[m.end():].lstrip()
        return sentence, remainder
    return "", buf


def build_user_content(transcript: str, image_b64: Optional[str]) -> list | str:
    if not image_b64:
        return transcript
    return [
        {"type": "text", "text": transcript},
        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_b64}"}},
    ]


@app.get("/api/voices")
async def list_voices():
    return {"voices": list(VOICES.keys()), "active": active_speaker}


@app.post("/api/set-voice")
async def set_voice(body: dict):
    global active_speaker
    name = body.get("voice", "")
    if name not in VOICES:
        return {"error": f"Unknown voice: {name}"}
    active_speaker = name
    return {"active": active_speaker}


@app.get("/")
async def index():
    return FileResponse(os.path.join(os.path.dirname(__file__), "index.html"))


@app.post("/api/voice")
async def voice_endpoint(
    audio: UploadFile = File(...),
    image: Optional[str] = Form(None),
):
    audio_bytes = await audio.read()

    # Snapshot the active speaker now — voice changes mid-response would garble audio
    speaker = active_speaker

    def generate():
        global conversation

        suffix = ".webm" if audio.content_type == "audio/webm" else ".wav"
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as f:
            f.write(audio_bytes)
            tmp_path = f.name

        try:
            transcript = transcribe(tmp_path)
        finally:
            os.unlink(tmp_path)

        if not transcript:
            yield 'data: {"type":"done"}\n\n'
            return

        yield f'data: {json.dumps({"type": "transcript", "text": transcript})}\n\n'

        user_content = build_user_content(transcript, image)
        conversation.append({"role": "user", "content": transcript})
        messages_for_request = conversation[:-1] + [{"role": "user", "content": user_content}]

        try:
            resp = requests.post(
                f"{LM_STUDIO_URL}/chat/completions",
                json={
                    "model": get_model_id(),
                    "messages": messages_for_request,
                    "stream": True,
                    "max_tokens": 512,
                    "temperature": 0.7,
                },
                stream=True,
                timeout=60,
            )
        except requests.exceptions.ConnectionError:
            msg = "LM Studio is not running. Please start it and load the model."
            yield f'data: {json.dumps({"type": "error", "text": msg})}\n\n'
            yield 'data: {"type":"done"}\n\n'
            return

        reply_tokens = []
        sentence_buf = ""
        # Futures submitted for synthesis, in order
        futures = []

        for line in resp.iter_lines():
            if not line:
                continue
            line = line.decode("utf-8")
            if not line.startswith("data: "):
                continue
            payload = line[6:]
            if payload == "[DONE]":
                break
            try:
                chunk = json.loads(payload)
                token = chunk["choices"][0]["delta"].get("content", "")
            except (json.JSONDecodeError, KeyError):
                continue

            if not token:
                continue

            reply_tokens.append(token)
            sentence_buf += token
            yield f'data: {json.dumps({"type": "token", "text": token})}\n\n'

            # Submit synthesis as soon as a complete sentence is ready
            sentence, sentence_buf = pop_sentence(sentence_buf)
            if sentence:
                futures.append(_synth_pool.submit(synthesize, sentence, speaker))

        # Synthesize any trailing text
        tail = sentence_buf.strip()
        if tail:
            futures.append(_synth_pool.submit(synthesize, tail, speaker))

        reply = "".join(reply_tokens)
        if not reply:
            yield 'data: {"type":"done"}\n\n'
            return

        conversation.append({"role": "assistant", "content": reply})

        # Stream audio in order as each synthesis future completes
        for future in futures:
            try:
                wav_bytes = future.result()
                b64 = base64.b64encode(wav_bytes).decode()
                yield f'data: {json.dumps({"type": "audio", "data": b64})}\n\n'
            except Exception as e:
                print(f"Synthesis error: {e}")

        yield 'data: {"type":"done"}\n\n'

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/reset")
async def reset():
    global conversation
    conversation = [{"role": "system", "content": SYSTEM_PROMPT}]
    return {"ok": True}
