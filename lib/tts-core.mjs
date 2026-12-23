import "./tts-core.js";

export const {
  DEFAULT_ATC_VOICE_ID,
  DEFAULT_PILOT_VOICES,
  DEFAULT_SYNC_SETTINGS,
  DEFAULT_LOCAL_SETTINGS,
  PILOT_BASE_EMOTIONS,
  resolveAtcVoiceId,
  sanitizePilotVoices,
  createVoiceAssigner,
  normalizeTransmissionText,
  insertPauseTags,
  decorateWithEmotion
} = globalThis.TwrctrlTtsCore;
