# Juni Live

A local, browser-based voice assistant that responds in your cloned voice.
Talk to it like Gemini Live — but everything runs on your own machine.

## Architecture

```
Browser mic
    │
    ▼ audio blob (WebM)
FastAPI (server.py)
    │
    ├─► Whisper (STT) ──────────────► transcript
    │
    ├─► LM Studio / Gemma 4 (LLM) ──► streamed text tokens
    │
    └─► CosyVoice2 (TTS) ───────────► WAV audio per sentence
            (zero-shot, your voice)
                │
                ▼ base64 WAV chunks via SSE
React frontend (Vite)
    │
    └─► Audio queue → speaker
```

**Data flow:**
1. Browser records mic audio and POSTs it to `/api/voice`
2. Whisper transcribes the audio locally
3. The transcript is sent to the Gemma 4 model running in LM Studio; tokens stream back
4. As the LLM response accumulates into complete sentences, each sentence is synthesized by CosyVoice2 using your voice reference
5. Audio chunks are sent back to the browser via Server-Sent Events and queued for gapless playback

## Prerequisites

| Dependency | Purpose |
|---|---|
| [CosyVoice](https://github.com/FunAudioLLM/CosyVoice) | Voice cloning TTS |
| [LM Studio](https://lmstudio.ai/) | Local LLM server (Gemma 4 or any model) |
| Node.js ≥ 18 | Vite frontend |
| Python ≥ 3.10 | FastAPI backend |
| CUDA GPU (recommended) | CosyVoice synthesis speed |

## Install On A New Computer

### 1. Install system tools

Install these first:

- Git
- Python 3.10+
- Node.js 18+
- LM Studio
- CUDA drivers/toolkit if you want GPU inference

Verify the basics:

```bash
python3 --version
node --version
npm --version
git --version
```

### 2. Clone this repo

```bash
git clone <this-repo> juni-live
cd juni-live
```

### 3. Clone and prepare CosyVoice

Clone CosyVoice somewhere on the machine, then follow its setup instructions for model downloads and environment creation.

Example:

```bash
git clone https://github.com/FunAudioLLM/CosyVoice.git
cd CosyVoice
python3 -m venv venv
source venv/bin/activate
```

After the CosyVoice environment exists, install this app's backend dependencies into that same environment:

```bash
cd /path/to/juni-live
source /path/to/CosyVoice/venv/bin/activate
pip install -r requirements.txt
```

`server.py` imports CosyVoice directly from the cloned repo, so `COSYVOICE_DIR` must point at a working local CosyVoice checkout.

### 4. Install frontend dependencies

```bash
cd frontend
npm install
cd ..
```

### 5. Create voice samples

Make a folder anywhere on disk for your voice references. Each voice needs a matching pair:

```text
/path/to/voices/
  myvoice.wav
  myvoice.txt
```

- `myvoice.wav` should be a clean 5-30 second recording of one speaker
- `myvoice.txt` should contain the exact transcript of that recording
- The filename stem becomes the speaker ID, so `myvoice.wav` and `myvoice.txt` produce speaker `myvoice`

You can add multiple voices by creating more `<name>.wav` and `<name>.txt` pairs in the same folder.

### 6. Configure `.env`

```bash
cp .env.example .env
```

Edit `.env`:

```env
COSYVOICE_DIR=/path/to/CosyVoice
VOICES_DIR=/path/to/voices
LM_STUDIO_URL=http://localhost:1234/v1
SPEAKER_ID=myvoice
```

- `COSYVOICE_DIR`: local CosyVoice clone
- `VOICES_DIR`: folder containing your `<name>.wav` and `<name>.txt` pairs
- `LM_STUDIO_URL`: LM Studio local server URL
- `SPEAKER_ID`: default voice to use on startup

### 7. Start LM Studio

Open LM Studio, load a model, and enable the local server under **Local Server**.

This app uses the OpenAI-compatible LM Studio endpoint and auto-detects the loaded model. Gemma 4 is a reasonable default, but any supported chat model should work.

### 8. Run the app

```bash
./run.sh
```

Then open **http://localhost:5173** in your browser.

- **Hold the orb** (or hold `Space`) to speak
- Release to send
- Click **New conversation** to reset context

## Project structure

```
juni-live/
├── server.py            # FastAPI backend (STT → LLM → TTS pipeline)
├── requirements.txt     # Python dependencies
├── run.sh               # Starts both backend and frontend
├── .env                 # Local config (not committed)
├── .env.example         # Config template
└── frontend/
    ├── vite.config.js   # Proxies /api to :8000
    └── src/
        ├── App.jsx                    # Main state and SSE stream handling
        ├── components/
        │   ├── Header.jsx             # Title and reset button
        │   ├── Chat.jsx               # Message bubbles
        │   └── OrbButton.jsx          # Mic button with state animations
        └── hooks/
            └── useAudioQueue.js       # Gapless audio playback queue
```

## Notes

- `run.sh` reads `COSYVOICE_DIR` from `.env` and uses `COSYVOICE_DIR/venv` by default. If your virtual environment lives elsewhere, set `VENV=/path/to/venv` before running it.
- First run registers every voice found in `VOICES_DIR` and saves the speaker embeddings, so subsequent starts are faster.
- The Vite dev server proxies `/api/*` to the FastAPI backend, so hot-reload works during frontend development.
- To use a different LLM, change the model in LM Studio — the backend auto-detects whichever model is loaded.
