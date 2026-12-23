import {
  DEFAULT_ATC_VOICE_ID,
  DEFAULT_LOCAL_SETTINGS,
  DEFAULT_PILOT_VOICES,
  DEFAULT_SYNC_SETTINGS,
  resolveAtcVoiceId,
  sanitizePilotVoices
} from "./lib/tts-core.mjs";

function buildDefaultFallbackVoices() {
  const ids = [DEFAULT_ATC_VOICE_ID, ...DEFAULT_PILOT_VOICES];
  const seen = new Set();
  const list = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    list.push({
      id,
      name: id,
      type: "preset",
      gender: "",
      language: ""
    });
  }
  return list;
}

function formatUpdatedAt(timestamp) {
  if (!timestamp || typeof timestamp !== "number") return "";
  try {
    return new Date(timestamp).toLocaleString("en-US");
  } catch {
    return "";
  }
}

export function initOptions({
  document: doc = globalThis.document,
  chrome: chromeApi = globalThis.chrome,
  Audio: AudioCtor = globalThis.Audio
} = {}) {
  const apiKeyInput = doc.getElementById("apiKeyInput");
  const saveKeyBtn = doc.getElementById("saveKeyBtn");
  const loadVoicesBtn = doc.getElementById("loadVoicesBtn");
  const apiKeyFeedback = doc.getElementById("apiKeyFeedback");
  const voiceSearch = doc.getElementById("voiceSearch");
  const voiceTypeFilter = doc.getElementById("voiceTypeFilter");
  const cacheStatus = doc.getElementById("cacheStatus");
  const voiceList = doc.getElementById("voiceList");
  const selectionSummary = doc.getElementById("selectionSummary");
  const voiceSaveStatus = doc.getElementById("voiceSaveStatus");
  const saveVoicesBtn = doc.getElementById("saveVoicesBtn");
  const resetDefaultsBtn = doc.getElementById("resetDefaultsBtn");

  let cachedVoices = [];
  let cachedUpdatedAt = 0;
  let selectedAtcVoiceId = DEFAULT_ATC_VOICE_ID;
  let selectedPilotVoices = new Set(DEFAULT_PILOT_VOICES);

  function setFeedback(el, message, isError = false) {
    el.textContent = message;
    el.classList.toggle("is-error", isError);
  }

  function getDisplayVoices() {
    return cachedVoices.length > 0 ? cachedVoices : buildDefaultFallbackVoices();
  }

  function filterVoices(voices) {
    const query = (voiceSearch.value || "").trim().toLowerCase();
    const typeFilter = voiceTypeFilter.value || "all";
    return voices.filter((voice) => {
      if (typeFilter !== "all" && voice.type !== typeFilter) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        voice.name,
        voice.id,
        voice.type,
        voice.language,
        voice.gender
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }

  function updateSummary() {
    const atcVoice = getDisplayVoices().find((v) => v.id === selectedAtcVoiceId);
    const atcLabel = atcVoice?.name || selectedAtcVoiceId;
    selectionSummary.textContent = `ATC: ${atcLabel} | Pilot Voice Pool: ${selectedPilotVoices.size} selected`;
    if (selectedPilotVoices.size === 0) {
      setFeedback(voiceSaveStatus, "Select at least 1 voice for the Pilot Voice Pool.", true);
    } else if (voiceSaveStatus.classList.contains("is-error")) {
      setFeedback(voiceSaveStatus, "", false);
    }
  }

  function updateCacheStatus() {
    if (cachedVoices.length === 0) {
      cacheStatus.textContent = "No cached voices yet. Showing built-in public default voices.";
      return;
    }
    const when = formatUpdatedAt(cachedUpdatedAt);
    cacheStatus.textContent = when
      ? `Showing ${cachedVoices.length} cached voices (Updated: ${when}).`
      : `Showing ${cachedVoices.length} cached voices.`;
  }

  async function previewVoice(voiceId, buttonEl) {
    const originalText = buttonEl.textContent;
    const apiKey = (apiKeyInput.value || "").trim();
    buttonEl.disabled = true;
    buttonEl.textContent = "Playing...";
    try {
      const isAtc = voiceId === selectedAtcVoiceId;
      const resp = await chromeApi.runtime.sendMessage({
        type: "SYNTHESIZE",
        text: isAtc
          ? "Iceair three zero six, wind two seven zero at eight, cleared for takeoff."
          : "Tower, Iceair three zero six ready for departure.",
        callsign: isAtc ? "ATC" : "ICE306",
        isOut: isAtc,
        voiceId,
        apiKey,
        requireMistral: true,
        force: true
      });
      if (resp?.ok && resp.audioBase64) {
        if (voiceSaveStatus.classList.contains("is-error")) {
          setFeedback(voiceSaveStatus, "", false);
        }
        const audio = new AudioCtor(`data:audio/mp3;base64,${resp.audioBase64}`);
        await audio.play();
      } else if (resp?.error || resp?.mistralError) {
        setFeedback(voiceSaveStatus, resp.error || resp.mistralError, true);
      } else if (resp?.fallbackUsed) {
        setFeedback(
          voiceSaveStatus,
          "Mistral preview failed and fell back to browser TTS. Check your API key and settings.",
          true
        );
      }
    } catch (err) {
      setFeedback(
        voiceSaveStatus,
        err instanceof Error ? err.message : "Failed to preview voice.",
        true
      );
    } finally {
      buttonEl.disabled = false;
      buttonEl.textContent = originalText;
    }
  }

  function createVoiceRow(voice) {
    const row = doc.createElement("div");
    row.className = "voice-row";

    const info = doc.createElement("div");
    info.className = "voice-info";

    const title = doc.createElement("div");
    title.className = "voice-title";

    const nameEl = doc.createElement("span");
    nameEl.textContent = voice.name || voice.id;

    const badge = doc.createElement("span");
    badge.className = voice.type === "custom" ? "badge is-custom" : "badge";
    badge.textContent = voice.type || "preset";

    title.appendChild(nameEl);
    title.appendChild(badge);
    info.appendChild(title);

    const metaParts = [voice.id];
    if (voice.language) metaParts.push(`Language: ${voice.language}`);
    if (voice.gender) metaParts.push(`Gender: ${voice.gender}`);
    const metaEl = doc.createElement("div");
    metaEl.className = "voice-meta";
    metaEl.textContent = metaParts.join(" · ");
    info.appendChild(metaEl);

    const controls = doc.createElement("div");
    controls.className = "voice-controls";

    const atcLabel = doc.createElement("label");
    atcLabel.className = "role-toggle";
    const atcRadio = doc.createElement("input");
    atcRadio.type = "radio";
    atcRadio.name = "atcVoice";
    atcRadio.value = voice.id;
    atcRadio.dataset.role = "atc";
    atcRadio.checked = voice.id === selectedAtcVoiceId;
    atcRadio.addEventListener("change", () => {
      if (atcRadio.checked) {
        selectedAtcVoiceId = voice.id;
        updateSummary();
      }
    });
    const atcText = doc.createElement("span");
    atcText.textContent = "ATC";
    atcLabel.appendChild(atcRadio);
    atcLabel.appendChild(atcText);

    const pilotLabel = doc.createElement("label");
    pilotLabel.className = "role-toggle";
    const pilotCheckbox = doc.createElement("input");
    pilotCheckbox.type = "checkbox";
    pilotCheckbox.value = voice.id;
    pilotCheckbox.dataset.role = "pilot";
    pilotCheckbox.checked = selectedPilotVoices.has(voice.id);
    pilotCheckbox.addEventListener("change", () => {
      if (pilotCheckbox.checked) {
        selectedPilotVoices.add(voice.id);
      } else {
        selectedPilotVoices.delete(voice.id);
      }
      updateSummary();
    });
    const pilotText = doc.createElement("span");
    pilotText.textContent = "Pilot Pool";
    pilotLabel.appendChild(pilotCheckbox);
    pilotLabel.appendChild(pilotText);

    const previewBtn = doc.createElement("button");
    previewBtn.type = "button";
    previewBtn.className = "secondary";
    previewBtn.textContent = "Preview";
    previewBtn.dataset.action = "preview";
    previewBtn.dataset.voiceId = voice.id;
    previewBtn.addEventListener("click", () => previewVoice(voice.id, previewBtn));

    controls.appendChild(atcLabel);
    controls.appendChild(pilotLabel);
    controls.appendChild(previewBtn);

    row.appendChild(info);
    row.appendChild(controls);
    return row;
  }

  function sortVoicesWithSelectedFirst(voices) {
    const getRank = (voice) => {
      if (voice.id === selectedAtcVoiceId) return 0;
      if (selectedPilotVoices.has(voice.id)) return 1;
      return 2;
    };
    return [...voices].sort((a, b) => getRank(a) - getRank(b));
  }

  function renderVoices() {
    updateCacheStatus();
    const filtered = sortVoicesWithSelectedFirst(filterVoices(getDisplayVoices()));
    if (filtered.length === 0) {
      const empty = doc.createElement("div");
      empty.className = "hint";
      empty.textContent = "No voices match the current filter.";
      voiceList.replaceChildren(empty);
    } else {
      voiceList.replaceChildren(...filtered.map(createVoiceRow));
    }
    updateSummary();
  }

  chromeApi.storage.local.get(DEFAULT_LOCAL_SETTINGS, (items) => {
    apiKeyInput.value = items?.mistralApiKey || "";
    cachedVoices = Array.isArray(items?.cachedVoices) ? items.cachedVoices : [];
    cachedUpdatedAt = typeof items?.cachedVoicesUpdatedAt === "number" ? items.cachedVoicesUpdatedAt : 0;
    renderVoices();
  });

  chromeApi.storage.sync.get(
    {
      atcVoiceId: DEFAULT_SYNC_SETTINGS.atcVoiceId,
      pilotVoiceIds: DEFAULT_SYNC_SETTINGS.pilotVoiceIds
    },
    (items) => {
      selectedAtcVoiceId = resolveAtcVoiceId(items?.atcVoiceId);
      selectedPilotVoices = new Set(sanitizePilotVoices(items?.pilotVoiceIds));
      renderVoices();
    }
  );

  saveKeyBtn.addEventListener("click", () => {
    const trimmed = (apiKeyInput.value || "").trim();
    apiKeyInput.value = trimmed;
    chromeApi.storage.local.set({ mistralApiKey: trimmed }, () => {
      setFeedback(
        apiKeyFeedback,
        trimmed ? "API key saved locally." : "API key cleared from local storage.",
        false
      );
    });
  });

  loadVoicesBtn.addEventListener("click", async () => {
    const apiKey = (apiKeyInput.value || "").trim();
    loadVoicesBtn.disabled = true;
    loadVoicesBtn.textContent = "Loading Voices...";
    setFeedback(apiKeyFeedback, "", false);

    try {
      const resp = await chromeApi.runtime.sendMessage({
        type: "FETCH_VOICES",
        apiKey
      });
      if (!resp?.ok) {
        setFeedback(apiKeyFeedback, resp?.error || "Failed to load voices from Mistral.", true);
        return;
      }
      cachedVoices = Array.isArray(resp.voices) ? resp.voices : [];
      cachedUpdatedAt = typeof resp.updatedAt === "number" ? resp.updatedAt : Date.now();
      setFeedback(apiKeyFeedback, `Loaded ${cachedVoices.length} voices.`, false);
      renderVoices();
    } catch (err) {
      setFeedback(
        apiKeyFeedback,
        err instanceof Error ? err.message : "Failed to load voices from Mistral.",
        true
      );
    } finally {
      loadVoicesBtn.disabled = false;
      loadVoicesBtn.textContent = "Load Voices";
    }
  });

  voiceSearch.addEventListener("input", renderVoices);
  voiceTypeFilter.addEventListener("change", renderVoices);

  function persistVoiceSelection(successMessage) {
    const payload = {
      atcVoiceId: resolveAtcVoiceId(selectedAtcVoiceId),
      pilotVoiceIds: Array.from(selectedPilotVoices)
    };
    chromeApi.storage.sync.set(payload, () => {
      setFeedback(voiceSaveStatus, successMessage, false);
    });
  }

  saveVoicesBtn.addEventListener("click", () => {
    if (selectedPilotVoices.size < 1) {
      setFeedback(voiceSaveStatus, "Select at least 1 voice for the Pilot Voice Pool.", true);
      return;
    }
    persistVoiceSelection("Voice settings saved.");
    renderVoices();
  });

  resetDefaultsBtn.addEventListener("click", () => {
    selectedAtcVoiceId = DEFAULT_ATC_VOICE_ID;
    selectedPilotVoices = new Set(DEFAULT_PILOT_VOICES);
    renderVoices();
    persistVoiceSelection("Reset to public default voices.");
  });
}

if (typeof document !== "undefined" && typeof chrome !== "undefined") {
  initOptions();
}
