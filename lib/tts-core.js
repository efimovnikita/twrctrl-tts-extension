((root) => {
  const DEFAULT_ATC_VOICE_ID = "en_paul_confident";

  const DEFAULT_PILOT_VOICES = [
    "voice_478",
    "voice_3150",
    "gb_jane_neutral",
    "gb_oliver_neutral"
  ];

  const DEFAULT_SYNC_SETTINGS = {
    enabled: true,
    speakOut: true,
    radioClick: true,
    radioFilter: true,
    useMistral: true,
    rate: 1.05,
    volume: 0.9,
    atcVoiceId: DEFAULT_ATC_VOICE_ID,
    pilotVoiceIds: [...DEFAULT_PILOT_VOICES]
  };

  const DEFAULT_LOCAL_SETTINGS = {
    mistralApiKey: "",
    cachedVoices: [],
    cachedVoicesUpdatedAt: 0
  };

  const PILOT_BASE_EMOTIONS = [
    "calm",
    "confident",
    "calm",
    "assertive",
    "calm",
    "tired"
  ];

  function resolveAtcVoiceId(atcVoiceId) {
    if (typeof atcVoiceId === "string" && atcVoiceId.trim()) {
      return atcVoiceId.trim();
    }
    return DEFAULT_ATC_VOICE_ID;
  }

  function sanitizePilotVoices(pilotVoiceIds) {
    if (!Array.isArray(pilotVoiceIds)) {
      return [...DEFAULT_PILOT_VOICES];
    }
    const unique = [];
    const seen = new Set();
    for (const item of pilotVoiceIds) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      unique.push(trimmed);
    }
    return unique.length > 0 ? unique : [...DEFAULT_PILOT_VOICES];
  }

  function createVoiceAssigner({
    atcVoiceId,
    pilotVoiceIds,
    randomFn = Math.random
  } = {}) {
    let currentAtcVoiceId = resolveAtcVoiceId(atcVoiceId);
    let currentPilotVoices = sanitizePilotVoices(pilotVoiceIds);
    const callsignVoiceMap = new Map();
    let nextPilotVoiceIdx = Math.floor(randomFn() * currentPilotVoices.length);

    return {
      pickVoiceId(callsign, isOut) {
        if (isOut) {
          return currentAtcVoiceId;
        }
        const key = typeof callsign === "string" ? callsign.trim().toUpperCase() : "";
        if (key && callsignVoiceMap.has(key)) {
          return callsignVoiceMap.get(key);
        }
        const voiceId = currentPilotVoices[nextPilotVoiceIdx % currentPilotVoices.length];
        nextPilotVoiceIdx++;
        if (key) {
          callsignVoiceMap.set(key, voiceId);
        }
        return voiceId;
      },

      updateConfig(config = {}) {
        if ("atcVoiceId" in config) {
          currentAtcVoiceId = resolveAtcVoiceId(config.atcVoiceId);
        }
        if ("pilotVoiceIds" in config) {
          currentPilotVoices = sanitizePilotVoices(config.pilotVoiceIds);
        }
      },

      resetSession() {
        callsignVoiceMap.clear();
        nextPilotVoiceIdx = Math.floor(randomFn() * currentPilotVoices.length);
      }
    };
  }

  function normalizeTransmissionText(text) {
    return String(text ?? "")
      .replace(/-/g, " ")
      .replace(/\s+/g, " ")
      .replace(/\s+([.,!?])/g, "$1")
      .trim();
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function insertPauseTags(text, { urgent = false } = {}) {
    const body = String(text ?? "");
    if (!body || urgent) {
      return body;
    }
    return body.replace(/([.!?]+)\s+(?=[\p{L}\p{N}])/gu, "$1 [pause] ");
  }

  function decorateWithEmotion(text, callsign, isOut) {
    const body = String(text ?? "");
    const isUrgent = /\b(go around|going around|reject|stop immediately|hold position|expedite|unable)\b/i.test(body);
    if (isUrgent) {
      return isOut
        ? `[emotion=urgent][pace=fast] ${body}`
        : `[emotion=tense][pace=fast] ${body}`;
    }

    const pacedBody = insertPauseTags(body);

    if (isOut) {
      return `[emotion=confident][pace=moderate] ${pacedBody}`;
    }

    const normalizedCallsign = typeof callsign === "string" ? callsign.trim().toUpperCase() : "";
    const h = normalizedCallsign ? hashString(normalizedCallsign) : 0;
    const emotion = PILOT_BASE_EMOTIONS[h % PILOT_BASE_EMOTIONS.length];
    return `[emotion=${emotion}][pace=moderate] ${pacedBody}`;
  }

  root.TwrctrlTtsCore = {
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
  };
})(globalThis);
