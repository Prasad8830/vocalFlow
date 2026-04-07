# VocalFlow Windows

A lightweight Windows tray application that records microphone audio, converts speech to text with Deepgram, improves grammar with Groq, and pastes the final text into the active app.

## Features

1. Global hotkey start/stop recording (`Alt+Space` by default)
2. Deepgram real-time transcription
3. Groq grammar post-processing
4. Auto text paste to current cursor location
5. Tray menu action to check Deepgram and Groq/Grok balance status

## Project Structure

1. `main.js`: Electron main process, tray, hotkey, balance checks, clipboard injection
2. `renderer.js`: Recording, Deepgram live streaming, optional Groq correction
3. `renderer.html`: Hidden renderer window used for media APIs
4. `configLoader.js`: Shared config + hardcoded Deepgram fallback key
5. `config.json`: Local overrides for keys and hotkey

## Configuration

1. Hardcoded Deepgram fallback key is in `configLoader.js` as `deepgram_key`.
2. You can override keys in `config.json`:

```json
{
	"deepgram_key": "",
	"grok_key": "",
	"hotkey": "Alt+Space"
}
```

Priority order:
1. `config.json` value (if provided)
2. Hardcoded fallback in `configLoader.js`

## Run Locally

1. Install dependencies:

```bash
npm install
```

2. Start app:

```bash
npm start
```

## Build ZIP (Windows)

```bash
npm run build
```

Output ZIP will be generated in `dist/`.

## Balance Check Behavior

From tray menu, click `Check Balances`:

1. Deepgram: fetches `/v1/balances` and shows remaining amount
2. Groq/Grok: tries credit endpoint, then falls back to key validation via `/openai/v1/models`

If Groq credits endpoint is unavailable for your account, app shows a valid-key status and asks to check Groq console for exact credits.

## GitHub Submission Checklist

1. Ensure `node_modules/` is not committed (`.gitignore` already added)
2. Commit all source files and README
3. Push to GitHub repository URL
4. Create share ZIP from project root excluding `node_modules` and `dist`

Example ZIP command:

```bash
zip -r vocalflow-windows-source.zip . -x "node_modules/*" "dist/*" "*.log"
```

## Notes

1. Keep real API keys private before public sharing
2. If hotkey registration fails, change `hotkey` in `config.json`
