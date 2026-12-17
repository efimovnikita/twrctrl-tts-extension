# Content Script Owns Session Voice State

- Status: accepted

`content.js` owns the Pilot Voice Pool, `callsignVoiceMap`, and `nextPilotVoiceIdx`, passing the resolved `voiceId` on every `SYNTHESIZE` message to `background.js`. `background.js` uses `msg.voiceId` directly (falling back to a default preset only if omitted).

Manifest V3 service workers terminate after ~30 seconds of idle time, which would reset in-memory callsign-to-voice mappings mid-session. Keeping session state in `content.js` ties its lifecycle to the active `#chatLog` tab without persisting ephemeral callsign mappings to storage.
