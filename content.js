(() => {
  const {
    DEFAULT_SYNC_SETTINGS,
    createVoiceAssigner,
    normalizeTransmissionText
  } = globalThis.TwrctrlTtsCore;

  let settings = { ...DEFAULT_SYNC_SETTINGS };
  let audioCtx = null;
  let observedChatLog = null;
  const queue = [];
  let isPlaying = false;
  const voiceAssigner = createVoiceAssigner({
    atcVoiceId: settings.atcVoiceId,
    pilotVoiceIds: settings.pilotVoiceIds
  });

  function syncVoiceAssigner() {
    voiceAssigner.updateConfig({
      atcVoiceId: settings.atcVoiceId,
      pilotVoiceIds: settings.pilotVoiceIds
    });
  }

  chrome.storage.sync.get(DEFAULT_SYNC_SETTINGS, (items) => {
    settings = { ...DEFAULT_SYNC_SETTINGS, ...items };
    syncVoiceAssigner();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      settings[key] = newValue;
    }
    if ("atcVoiceId" in changes || "pilotVoiceIds" in changes) {
      syncVoiceAssigner();
    }
    if (!settings.enabled) {
      queue.length = 0;
    }
  });

  function ensureAudioCtx() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playRadioClick(isEnd = false) {
    if (!settings.radioClick) return;
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;

      const duration = isEnd ? 0.045 : 0.035;
      const sampleRate = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, Math.floor(sampleRate * duration), sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const env = 1 - i / data.length;
        data[i] = (Math.random() * 2 - 1) * env * 0.25;
      }

      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = isEnd ? 1400 : 1900;
      filter.Q.value = 1.5;

      const gain = ctx.createGain();
      gain.gain.value = Math.min(1, Math.max(0, settings.volume * 0.35));

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start();
    } catch {
      // Ignore audio errors before user gesture
    }
  }

  function base64ToArrayBuffer(base64) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  }

  async function playAudioBase64(base64) {
    const ctx = ensureAudioCtx();
    if (ctx) {
      try {
        const arrayBuf = base64ToArrayBuffer(base64);
        const audioBuf = await ctx.decodeAudioData(arrayBuf);
        await new Promise((resolve) => {
          const src = ctx.createBufferSource();
          src.buffer = audioBuf;
          src.playbackRate.value = Math.min(1.5, Math.max(0.7, settings.rate));

          const gain = ctx.createGain();
          gain.gain.value = Math.min(1, Math.max(0, settings.volume));

          if (settings.radioFilter) {
            const hp = ctx.createBiquadFilter();
            hp.type = "highpass";
            hp.frequency.value = 320;

            const lp = ctx.createBiquadFilter();
            lp.type = "lowpass";
            lp.frequency.value = 3200;

            src.connect(hp);
            hp.connect(lp);
            lp.connect(gain);
          } else {
            src.connect(gain);
          }

          gain.connect(ctx.destination);
          src.onended = resolve;
          src.start();
        });
        return;
      } catch (err) {
        console.warn("[TWRCTRL TTS] WebAudio decode failed, using <audio> fallback:", err);
      }
    }

    await new Promise((resolve) => {
      const audio = new Audio(`data:audio/mp3;base64,${base64}`);
      audio.volume = Math.min(1, Math.max(0, settings.volume));
      audio.playbackRate = Math.min(1.5, Math.max(0.7, settings.rate));
      audio.onended = resolve;
      audio.onerror = resolve;
      audio.play().catch(resolve);
    });
  }

  async function processQueue() {
    if (isPlaying || queue.length === 0 || !settings.enabled) return;
    isPlaying = true;

    const item = queue.shift();
    try {
      const voiceId = voiceAssigner.pickVoiceId(item.callsign, item.isOut);
      const resp = await chrome.runtime.sendMessage({
        type: "SYNTHESIZE",
        text: item.text,
        callsign: item.callsign,
        isOut: item.isOut,
        voiceId
      });

      if (resp?.ok && resp.audioBase64) {
        console.log(`[TWRCTRL TTS] Playing (${resp.voiceId}):`, item.text);
        playRadioClick(false);
        await playAudioBase64(resp.audioBase64);
        playRadioClick(true);
      }
    } catch (err) {
      console.error("[TWRCTRL TTS] Playback error:", err);
    } finally {
      isPlaying = false;
      setTimeout(processQueue, 120);
    }
  }

  function extractLineText(lineEl) {
    const words = lineEl.querySelectorAll(".chat-word-text");
    if (words.length > 0) {
      const raw = Array.from(words)
        .map((el) => el.textContent.trim())
        .filter(Boolean)
        .join(" ");
      return normalizeTransmissionText(raw);
    }

    const clone = lineEl.cloneNode(true);
    clone.querySelectorAll(".dir, .chat-dot").forEach((n) => n.remove());
    return normalizeTransmissionText(clone.textContent);
  }

  function enqueueLine(lineEl) {
    if (!settings.enabled) return;
    if (lineEl.dataset.ttsQueued === "1") return;

    const isIn = lineEl.classList.contains("in");
    const isOut = lineEl.classList.contains("out");
    if (!isIn && !(isOut && settings.speakOut)) return;

    lineEl.dataset.ttsQueued = "1";

    let lastText = "";
    let stableCount = 0;

    const tryRead = (attemptsLeft) => {
      const text = extractLineText(lineEl);
      const hasFinishedDot = Boolean(lineEl.querySelector(".chat-dot.on"));

      if (text && text === lastText) {
        stableCount++;
      } else {
        lastText = text;
        stableCount = 0;
      }

      const isReady = text && (hasFinishedDot || stableCount >= 3);
      if (!isReady && attemptsLeft > 0) {
        setTimeout(() => tryRead(attemptsLeft - 1), 150);
        return;
      }

      if (!text) return;

      if (queue.length >= 8) {
        queue.shift();
      }
      const callsign = (
        lineEl.dataset.cs ||
        (!isOut ? lineEl.querySelector(".dir")?.textContent?.trim() : "") ||
        ""
      );
      queue.push({
        text,
        callsign,
        isOut
      });
      processQueue();
    };

    tryRead(60);
  }

  function attachToChatLog(chatLog) {
    if (!chatLog || observedChatLog === chatLog) return;
    observedChatLog = chatLog;
    voiceAssigner.resetSession();

    const existingLines = chatLog.querySelectorAll(".chat-line");
    existingLines.forEach((el) => {
      el.dataset.ttsQueued = "1";
    });

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "attributes" && mutation.target instanceof Element) {
          if (mutation.target.classList.contains("chat-line")) {
            enqueueLine(mutation.target);
          }
          continue;
        }
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (node.classList.contains("chat-line")) {
            enqueueLine(node);
          } else {
            node.querySelectorAll?.(".chat-line").forEach(enqueueLine);
          }
        }
      }
    });

    observer.observe(chatLog, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"]
    });
    console.log(`[TWRCTRL TTS] Attached to #chatLog (skipped ${existingLines.length} existing lines)`);
  }

  function init() {
    const existing = document.getElementById("chatLog");
    if (existing) attachToChatLog(existing);

    const rootObserver = new MutationObserver(() => {
      const chatLog = document.getElementById("chatLog");
      if (chatLog && chatLog !== observedChatLog) {
        attachToChatLog(chatLog);
      }
    });

    rootObserver.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
