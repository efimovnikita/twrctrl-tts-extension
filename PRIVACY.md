# Privacy Policy — TWRCTRL Radio TTS

**TWRCTRL Radio TTS** is a zero-build, open-source Chrome extension for [TWRCTRL](https://twrctrl.com). Your privacy is respected by design: the extension collects **no personal data, telemetry, analytics, or usage tracking**, and operates with **no developer-hosted backend** or intermediary servers.

## Data Stored in Your Browser

The extension uses Chrome's split storage architecture to keep credentials strictly local:

- **`chrome.storage.local` (device-only, never synced):**
  - Your optional Mistral API key.
  - Your cached Mistral voice catalog metadata (voice names, IDs, types, language/gender labels, and cache timestamp).
- **`chrome.storage.sync` (lightweight preferences only):**
  - Playback toggles (`enabled`, `speakOut`, `useMistral`, `radioFilter`, `radioClick`), speech rate, volume, and selected ATC / Pilot voice IDs.
  - No API keys, credentials, or radio transcripts are ever stored in sync storage.

## External Network Requests

- **Optional direct calls to Mistral AI (`https://api.mistral.ai/*`):**
  - Made **only** when **Use Mistral Voxtral** is enabled and you have configured your own Mistral API key (or when you click **Load Voices** or **Preview** in extension settings).
  - Radio transmission text is sent directly from your browser to `https://api.mistral.ai/v1/audio/speech` for text-to-speech synthesis, and voice catalog requests are sent to `https://api.mistral.ai/v1/audio/voices`, authenticated with your own API key.
  - Data sent to Mistral AI is governed by [Mistral AI's Privacy Policy](https://mistral.ai/terms/#privacy-policy).
- **Zero network requests in fallback mode:**
  - If no Mistral API key is set or Mistral mode is turned off, the extension uses the browser's built-in `chrome.tts` engine locally and makes no external network requests.

## Website Access

- The content script runs **only** on `https://twrctrl.com/*` and `https://www.twrctrl.com/*`.
- It observes only the `#chatLog` element in active TWRCTRL tabs to detect new ATC and pilot radio transmissions for speech playback. It does not access, read, or collect data from any other websites or tabs.

## Data Sharing & Retention

- The developer does not collect, receive, store, or sell any user data.
- You can remove your Mistral API key at any time by clearing the API key field in **Voice & API Settings** and clicking **Save Key**, or delete all locally stored extension data by uninstalling the extension from Chrome.

## Contact

If you have questions or concerns about this privacy policy, please open an issue on GitHub:  
[https://github.com/efimovnikita/twrctrl-tts-extension/issues](https://github.com/efimovnikita/twrctrl-tts-extension/issues)
