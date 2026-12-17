import {
  DEFAULT_LOCAL_SETTINGS,
  DEFAULT_SYNC_SETTINGS,
  sanitizePilotVoices
} from "./lib/tts-core.mjs";

export function initPopup({
  document: doc = globalThis.document,
  chrome: chromeApi = globalThis.chrome,
  Audio: AudioCtor = globalThis.Audio
} = {}) {
  const enabledEl = doc.getElementById("enabled");
  const speakOutEl = doc.getElementById("speakOut");
  const useMistralEl = doc.getElementById("useMistral");
  const radioFilterEl = doc.getElementById("radioFilter");
  const radioClickEl = doc.getElementById("radioClick");
  const rateEl = doc.getElementById("rate");
  const volumeEl = doc.getElementById("volume");
  const rateValEl = doc.getElementById("rateVal");
  const volumeValEl = doc.getElementById("volumeVal");
  const apiKeyStatusEl = doc.getElementById("apiKeyStatus");
  const apiKeyHintEl = doc.getElementById("apiKeyHint");
  const settingsBtn = doc.getElementById("settingsBtn");
  const testBtn = doc.getElementById("testBtn");

  let currentPilotVoices = [...DEFAULT_SYNC_SETTINGS.pilotVoiceIds];

  function updateLabels() {
    rateValEl.textContent = `${Number(rateEl.value).toFixed(2)}x`;
    volumeValEl.textContent = `${Math.round(Number(volumeEl.value) * 100)}%`;
  }

  function updateApiKeyStatus(apiKey) {
    const isConfigured = typeof apiKey === "string" && apiKey.trim().length > 0;
    apiKeyStatusEl.textContent = isConfigured ? "Configured" : "Not configured";
    apiKeyStatusEl.classList.toggle("is-configured", isConfigured);
    if (apiKeyHintEl) {
      apiKeyHintEl.textContent = isConfigured
        ? "Stored locally in this browser."
        : "Stored locally. Browser TTS fallback is used without a key.";
    }
  }

  function applySyncSettings(items) {
    enabledEl.checked = Boolean(items.enabled);
    speakOutEl.checked = Boolean(items.speakOut);
    useMistralEl.checked = Boolean(items.useMistral);
    radioFilterEl.checked = Boolean(items.radioFilter);
    radioClickEl.checked = Boolean(items.radioClick);
    rateEl.value = items.rate;
    volumeEl.value = items.volume;
    currentPilotVoices = sanitizePilotVoices(items.pilotVoiceIds);
    updateLabels();
  }

  function saveSyncSettings() {
    chromeApi.storage.sync.set({
      enabled: enabledEl.checked,
      speakOut: speakOutEl.checked,
      useMistral: useMistralEl.checked,
      radioFilter: radioFilterEl.checked,
      radioClick: radioClickEl.checked,
      rate: Number(rateEl.value),
      volume: Number(volumeEl.value)
    });
  }

  chromeApi.storage.sync.get(DEFAULT_SYNC_SETTINGS, (items) => {
    applySyncSettings({ ...DEFAULT_SYNC_SETTINGS, ...items });
  });

  chromeApi.storage.local.get(DEFAULT_LOCAL_SETTINGS, (items) => {
    updateApiKeyStatus(items?.mistralApiKey);
  });

  chromeApi.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && "mistralApiKey" in changes) {
      updateApiKeyStatus(changes.mistralApiKey.newValue);
      return;
    }

    if (area === "sync") {
      if ("pilotVoiceIds" in changes) {
        currentPilotVoices = sanitizePilotVoices(changes.pilotVoiceIds.newValue);
      }
      if ("enabled" in changes) enabledEl.checked = Boolean(changes.enabled.newValue);
      if ("speakOut" in changes) speakOutEl.checked = Boolean(changes.speakOut.newValue);
      if ("useMistral" in changes) useMistralEl.checked = Boolean(changes.useMistral.newValue);
      if ("radioFilter" in changes) radioFilterEl.checked = Boolean(changes.radioFilter.newValue);
      if ("radioClick" in changes) radioClickEl.checked = Boolean(changes.radioClick.newValue);
      if ("rate" in changes) {
        rateEl.value = changes.rate.newValue;
        updateLabels();
      }
      if ("volume" in changes) {
        volumeEl.value = changes.volume.newValue;
        updateLabels();
      }
    }
  });

  [enabledEl, speakOutEl, useMistralEl, radioFilterEl, radioClickEl].forEach((el) => {
    el.addEventListener("change", saveSyncSettings);
  });

  [rateEl, volumeEl].forEach((el) => {
    el.addEventListener("input", () => {
      updateLabels();
      saveSyncSettings();
    });
  });

  settingsBtn.addEventListener("click", () => {
    chromeApi.runtime.openOptionsPage();
  });

  testBtn.addEventListener("click", async () => {
    testBtn.disabled = true;
    testBtn.textContent = "Synthesizing...";
    try {
      const resp = await chromeApi.runtime.sendMessage({
        type: "SYNTHESIZE",
        text: "Tower, Iceair three zero six ready to taxi.",
        callsign: "ICE306",
        isOut: false,
        voiceId: currentPilotVoices[0],
        force: true
      });
      if (resp?.ok && resp.audioBase64) {
        const audio = new AudioCtor(`data:audio/mp3;base64,${resp.audioBase64}`);
        audio.volume = Number(volumeEl.value);
        audio.playbackRate = Number(rateEl.value);
        await audio.play();
      }
    } finally {
      testBtn.disabled = false;
      testBtn.textContent = "Test Radio";
    }
  });
}

if (typeof document !== "undefined" && typeof chrome !== "undefined") {
  initPopup();
}
