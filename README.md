# TWRCTRL Radio TTS

A lightweight, zero-build Chrome Extension (Manifest V3) that observes live ATC and Pilot radio transmissions in [TWRCTRL](https://twrctrl.com) and speaks them in real time using **Mistral Voxtral TTS**, with optional VHF radio filtering, PTT squelch clicks, and automatic `chrome.tts` fallback.

## Demo

[![Watch TWRCTRL Radio TTS Demo on YouTube](https://img.youtube.com/vi/PsNwc31r2pY/maxresdefault.jpg)](https://youtu.be/PsNwc31r2pY?si=QFHk9sIPtBYtsgnG)

> [Watch the demo on YouTube](https://youtu.be/PsNwc31r2pY?si=QFHk9sIPtBYtsgnG) to see live ATC and Pilot radio synthesis in action.

## Video Overview & Community

A big thank-you to **Sean Tiernan** for putting together a [6-minute video overview of TWRCTRL Radio TTS](https://youtu.be/n2T5rDTgQBI)! It walks through the extension and showcases the voices in action.

Be sure to check out his channels, **Sky Squad TV** and **Sky Squad TV+**, on [YouTube (@NZCHSkySquad)](https://www.youtube.com/@NZCHSkySquad) for more aviation content and community coverage.

## Features

- **Live Radio Observation:** Automatically detects new incoming (Pilot) and outgoing (ATC) transmissions in `#chatLog` on `twrctrl.com`.
- **Mistral Voxtral TTS Integration:** Uses `voxtral-mini-tts-3-1` with aviation-aware text normalization and contextual emotion, pace, and pause tags (`urgent`/`tense` for go-arounds, rejections, and expedite instructions, plus subtle `[pause]` breaks between sentences).
- **Configurable ATC Voice & Pilot Voice Pool:**
  - Load all `preset` and `custom` voices available to your Mistral account directly from the extension's Options page.
  - Preview any voice with a test transmission before saving.
  - Select a dedicated **ATC** voice (defaults to `en_paul_confident`) and a **Pilot Voice Pool** (defaults to 4 public presets).
  - **Sticky Round-Robin Assignment:** Each aircraft callsign is assigned a voice from the Pilot Voice Pool in round-robin order (with a randomized starting offset per session) and keeps that voice for the entire session.
- **VHF Radio Effect & PTT Clicks:** Optional Web Audio API bandpass filtering (320–3200 Hz via high-pass and low-pass filters) and synthesized squelch/PTT click cues.
- **Automatic Browser Fallback:** Seamlessly falls back to the built-in `chrome.tts` engine if no Mistral API key is configured, Mistral mode is disabled, or an API request fails.
- **Split Storage Architecture:** Your Mistral API key and cached voice catalog stay strictly local in `chrome.storage.local`, while playback settings and selected voice IDs sync via `chrome.storage.sync`.

## Installation

### From Chrome Web Store
Install directly from the [Chrome Web Store](https://chromewebstore.google.com/detail/twrctrl-radio-tts/ebkkfnbkpbknepdggccadgjbjjmicgji).

### From Source (Developer Mode)
1. Clone or download this repository:
   ```bash
   git clone https://github.com/efimovnikita/twrctrl-tts-extension.git
   ```
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the repository root folder.

## Setup & Configuration

1. **Get a Mistral API Key:**
   - Sign in at [console.mistral.ai](https://console.mistral.ai/) and create an API key.
2. **Open Extension Settings:**
   - Click the **TWRCTRL Radio TTS** toolbar icon and click **Voice & API Settings** (or right-click the extension icon → **Options**).
3. **Save Your Key & Load Voices:**
   - Paste your Mistral API key into the **Mistral API Key** field and click **Save Key**.
   - Click **Load Voices** to fetch all available `preset` and `custom` voices from Mistral.
4. **Configure Voices:**
   - Choose one voice for **ATC** and at least one voice for the **Pilot Voice Pool** (you can search/filter and click **Preview** on any voice).
   - Click **Save Voice Settings** (or **Reset Defaults** to restore the public presets).
5. **Control Playback in the Popup:**
   - Toggle **Enable Radio TTS**, **Speak Outgoing ATC**, **Mistral Voxtral TTS**, **VHF Radio Filter**, and **PTT Clicks**, or adjust **Speed** and **Volume**.
   - Use **Test Radio** to verify audio playback at any time.

## How Voice Pool & VHF Radio Filtering Work

- **Voice Pool:** During an active TWRCTRL session, the content script maintains a per-callsign map. When a new Pilot callsign transmits, it receives the next voice from your configured **Pilot Voice Pool** and retains that voice for all subsequent transmissions in the session. If the pool is empty or unconfigured, it safely falls back to the 4 default public presets.
- **VHF Radio Effect:** When **VHF Radio Filter** is enabled, synthesized audio is routed through a Web Audio API chain featuring high-pass (320 Hz) and low-pass (3200 Hz) filters to emulate aviation VHF radio communications. When **PTT Clicks** is enabled, start (1900 Hz) and end (1400 Hz) bandpass-filtered noise bursts are synthesized procedurally via Web Audio API.

## Permissions & Privacy

TWRCTRL Radio TTS requests only the minimum permissions required to function:

- **`storage`**: Stores your playback preferences and selected voice IDs in `chrome.storage.sync`, and stores your Mistral API key plus cached voice metadata locally in `chrome.storage.local` (never synced to your Google account).
- **`tts`**: Provides local speech synthesis fallback via the browser's built-in `chrome.tts` engine when no Mistral API key is set, Mistral TTS is toggled off, or the API is unavailable.
- **`https://api.mistral.ai/*` (Host Permission)**: Sends TTS synthesis requests (`/v1/audio/speech`) and voice catalog requests (`/v1/audio/voices`) directly from your browser to Mistral AI using your own API key.
- **Content Script (`https://twrctrl.com/*`, `https://www.twrctrl.com/*`)**: Observes `#chatLog` DOM updates in TWRCTRL tabs to trigger radio speech.

**Privacy Policy:**
- This extension collects **no telemetry, analytics, or usage tracking**.
- There is **no developer-hosted backend** or intermediary server.
- Your Mistral API key is stored **exclusively in `chrome.storage.local`** on your device and is sent only to `https://api.mistral.ai/*`.
- Radio transmission text is sent directly to Mistral AI **only** when **Mistral Voxtral TTS** is enabled and an API key is configured.

## Development & Packaging

- **Run Unit Tests** (requires Node.js 20+, zero npm dependencies):
  ```bash
  node --test
  ```
- **Build Chrome Web Store `.zip` Package** (Windows PowerShell):
  ```powershell
  pwsh -File scripts/package.ps1
  ```
  The script creates a clean `.zip` archive in `dist/` containing only runtime extension files, validates `manifest.json`, verifies all referenced files and icons are present, and ensures development/secret files (`.git`, `config.local.js`, `tests/`, `docs/`, `.tickets/`) are excluded.

## License

This project is licensed under the [MIT License](LICENSE).
