import {
  DEFAULT_LOCAL_SETTINGS,
  DEFAULT_SYNC_SETTINGS,
  decorateWithEmotion,
  resolveAtcVoiceId,
  sanitizePilotVoices
} from "./lib/tts-core.mjs";
import { fetchAllVoices } from "./lib/mistral-voices.js";

const MISTRAL_TTS_URL = "https://api.mistral.ai/v1/audio/speech";
export const MISTRAL_MODEL = "voxtral-mini-tts-3-1";

let syncSettings = { ...DEFAULT_SYNC_SETTINGS };
let localSettings = { ...DEFAULT_LOCAL_SETTINGS };
const dirtySyncKeys = new Set();
const dirtyLocalKeys = new Set();
let settingsLoadedPromise = null;

function readStorageArea(area, defaults) {
  return new Promise((resolve) => {
    chrome.storage[area].get(defaults, (items) => {
      resolve({ ...defaults, ...items });
    });
  });
}

function writeLocalStorage(payload, storageLocal = chrome?.storage?.local) {
  return new Promise((resolve) => {
    if (!storageLocal) {
      resolve();
      return;
    }
    storageLocal.set(payload, () => resolve());
  });
}

export async function fetchAndCacheVoices({
  apiKey,
  fallbackApiKey = "",
  storageLocal = typeof chrome !== "undefined" ? chrome?.storage?.local : null,
  fetchFn = globalThis.fetch,
  nowFn = Date.now
} = {}) {
  const effectiveKey = typeof apiKey === "string" && apiKey.trim()
    ? apiKey.trim()
    : (fallbackApiKey || "").trim();

  try {
    const voices = await fetchAllVoices(effectiveKey, fetchFn);
    const updatedAt = nowFn();
    await writeLocalStorage(
      {
        cachedVoices: voices,
        cachedVoicesUpdatedAt: updatedAt
      },
      storageLocal
    );
    return { ok: true, voices, updatedAt };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

function ensureSettingsLoaded() {
  if (settingsLoadedPromise) return settingsLoadedPromise;
  settingsLoadedPromise = Promise.all([
    readStorageArea("sync", DEFAULT_SYNC_SETTINGS).then((items) => {
      for (const [key, value] of Object.entries(items)) {
        if (!dirtySyncKeys.has(key)) {
          syncSettings[key] = value;
        }
      }
    }),
    readStorageArea("local", DEFAULT_LOCAL_SETTINGS).then((items) => {
      for (const [key, value] of Object.entries(items)) {
        if (!dirtyLocalKeys.has(key)) {
          localSettings[key] = value;
        }
      }
    })
  ]);
  return settingsLoadedPromise;
}

if (typeof chrome !== "undefined" && chrome?.storage && chrome?.runtime) {
  ensureSettingsLoaded();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync") {
      for (const [key, { newValue }] of Object.entries(changes)) {
        dirtySyncKeys.add(key);
        syncSettings[key] = newValue;
      }
      if (!syncSettings.enabled) {
        chrome.tts.stop();
      }
      return;
    }

    if (area === "local") {
      for (const [key, { newValue }] of Object.entries(changes)) {
        if (key in DEFAULT_LOCAL_SETTINGS) {
          dirtyLocalKeys.add(key);
          localSettings[key] = newValue;
        }
      }
    }
  });
}

function getApiKey() {
  return (localSettings.mistralApiKey || "").trim();
}

function resolveVoiceId(msgVoiceId, isOut) {
  if (typeof msgVoiceId === "string" && msgVoiceId.trim()) {
    return msgVoiceId.trim();
  }
  if (isOut) {
    return resolveAtcVoiceId(syncSettings.atcVoiceId);
  }
  return sanitizePilotVoices(syncSettings.pilotVoiceIds)[0];
}

export async function synthesizeMistral(
  text,
  callsign,
  isOut,
  msgVoiceId,
  { apiKey = getApiKey(), fetchFn = globalThis.fetch } = {}
) {
  const effectiveKey = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!effectiveKey) {
    throw new Error("Missing Mistral API key");
  }

  const voiceId = resolveVoiceId(msgVoiceId, isOut);
  const decoratedInput = decorateWithEmotion(text, callsign, isOut);
  const res = await fetchFn(MISTRAL_TTS_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${effectiveKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: MISTRAL_MODEL,
      input: decoratedInput,
      voice_id: voiceId,
      response_format: "mp3"
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Mistral TTS HTTP ${res.status}: ${errText}`);
  }

  const data = await res.json();
  if (!data?.audio_data) {
    throw new Error("Mistral TTS response missing audio_data");
  }

  return { audioBase64: data.audio_data, voiceId };
}

function speakFallback(text, isOut) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const timer = setTimeout(finish, 15000);
    chrome.tts.speak(text, {
      lang: "en-US",
      rate: syncSettings.rate,
      pitch: isOut ? 0.94 : 1.04,
      volume: syncSettings.volume,
      onEvent: (event) => {
        if (["end", "error", "interrupted", "cancelled"].includes(event.type)) {
          clearTimeout(timer);
          finish();
        }
      }
    });
  });
}

export async function handleSynthesizeRequest(
  msg,
  {
    getSyncSettings = () => syncSettings,
    getStoredApiKey = getApiKey,
    synthesizeFn = synthesizeMistral,
    fallbackFn = speakFallback,
    warnFn = console.warn
  } = {}
) {
  const currentSync = getSyncSettings();
  if (!currentSync.enabled && !msg?.force) {
    return { ok: false, disabled: true };
  }

  const requireMistral = Boolean(msg?.requireMistral);
  const effectiveApiKey =
    typeof msg?.apiKey === "string" && msg.apiKey.trim()
      ? msg.apiKey.trim()
      : getStoredApiKey();

  let mistralError = "";
  if (currentSync.useMistral || requireMistral) {
    try {
      const { audioBase64, voiceId } = await synthesizeFn(
        msg.text,
        msg.callsign,
        Boolean(msg.isOut),
        msg.voiceId,
        { apiKey: effectiveApiKey }
      );
      return { ok: true, audioBase64, voiceId };
    } catch (err) {
      mistralError = err instanceof Error ? err.message : String(err);
      warnFn("[TWRCTRL TTS] Mistral failed:", err);
      if (requireMistral) {
        return { ok: false, error: mistralError };
      }
    }
  }

  await fallbackFn(msg.text, Boolean(msg.isOut));
  return mistralError
    ? { ok: true, fallbackUsed: true, mistralError }
    : { ok: true, fallbackUsed: true };
}

if (typeof chrome !== "undefined" && chrome?.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "SYNTHESIZE") {
      (async () => {
        await ensureSettingsLoaded();
        const result = await handleSynthesizeRequest(msg);
        sendResponse(result);
      })();

      return true;
    }

    if (msg?.type === "FETCH_VOICES") {
      (async () => {
        await ensureSettingsLoaded();
        const result = await fetchAndCacheVoices({
          apiKey: msg.apiKey,
          fallbackApiKey: getApiKey()
        });
        sendResponse(result);
      })();

      return true;
    }
  });
}
