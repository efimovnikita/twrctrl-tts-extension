import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_PILOT_VOICES } from "../lib/tts-core.mjs";
import { initPopup } from "../popup.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function createFakeElement(id, initial = {}) {
  const listeners = new Map();
  const classes = new Set();
  return {
    id,
    checked: Boolean(initial.checked),
    value: initial.value ?? "",
    textContent: initial.textContent ?? "",
    disabled: false,
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) classes.delete(name);
          else classes.add(name);
          return;
        }
        if (force) classes.add(name);
        else classes.delete(name);
      },
      contains(name) { return classes.has(name); }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async dispatch(type) {
      for (const fn of listeners.get(type) ?? []) {
        await fn({ target: this });
      }
    }
  };
}

function createHarness({ syncData = {}, localData = {}, sendMessageImpl } = {}) {
  const elements = new Map([
    ["enabled", createFakeElement("enabled")],
    ["speakOut", createFakeElement("speakOut")],
    ["useMistral", createFakeElement("useMistral")],
    ["radioFilter", createFakeElement("radioFilter")],
    ["radioClick", createFakeElement("radioClick")],
    ["rate", createFakeElement("rate", { value: "1.05" })],
    ["volume", createFakeElement("volume", { value: "0.9" })],
    ["rateVal", createFakeElement("rateVal")],
    ["volumeVal", createFakeElement("volumeVal")],
    ["apiKeyStatus", createFakeElement("apiKeyStatus")],
    ["apiKeyHint", createFakeElement("apiKeyHint")],
    ["settingsBtn", createFakeElement("settingsBtn", { textContent: "Voice & API Settings" })],
    ["testBtn", createFakeElement("testBtn", { textContent: "Test Radio" })]
  ]);

  const storageListeners = [];
  const syncSetCalls = [];
  const sentMessages = [];
  const playedAudio = [];
  let openOptionsCalled = 0;

  const chrome = {
    storage: {
      sync: {
        get(defaults, cb) {
          cb({ ...defaults, ...syncData });
        },
        set(payload) {
          syncSetCalls.push(payload);
        }
      },
      local: {
        get(defaults, cb) {
          cb({ ...defaults, ...localData });
        }
      },
      onChanged: {
        addListener(fn) {
          storageListeners.push(fn);
        }
      }
    },
    runtime: {
      openOptionsPage() {
        openOptionsCalled++;
      },
      async sendMessage(msg) {
        sentMessages.push(msg);
        if (sendMessageImpl) return sendMessageImpl(msg);
        return { ok: true, fallbackUsed: true };
      }
    }
  };

  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.volume = 1;
      this.playbackRate = 1;
    }
    async play() {
      playedAudio.push({
        src: this.src,
        volume: this.volume,
        playbackRate: this.playbackRate
      });
    }
  }

  const document = {
    getElementById(id) {
      return elements.get(id) ?? null;
    }
  };

  initPopup({ document, chrome, Audio: FakeAudio });

  return {
    elements,
    syncSetCalls,
    sentMessages,
    playedAudio,
    get openOptionsCalled() {
      return openOptionsCalled;
    },
    emitStorageChange(changes, area) {
      for (const fn of storageListeners) {
        fn(changes, area);
      }
    }
  };
}

test("popup.html uses English UI, removes mistralApiKey input, and includes required controls", () => {
  const html = fs.readFileSync(path.join(repoRoot, "popup.html"), "utf8");
  assert.match(html, /<html\s+lang="en">/i);
  assert.equal(/id="mistralApiKey"/.test(html), false);
  assert.equal(/[\u0400-\u04FF]/.test(html), false, "popup.html should not contain Cyrillic text");

  for (const id of [
    "enabled",
    "speakOut",
    "useMistral",
    "radioFilter",
    "radioClick",
    "rate",
    "volume",
    "apiKeyStatus",
    "settingsBtn",
    "testBtn"
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `Missing element #${id}`);
  }
  assert.match(html, /Voice &amp; API Settings|Voice & API Settings/);
  assert.match(html, /Test Radio/);
});

test("initPopup loads sync settings and saves toggles/sliders to chrome.storage.sync without mistralApiKey", async () => {
  const h = createHarness({
    syncData: {
      enabled: false,
      speakOut: true,
      useMistral: false,
      radioFilter: true,
      radioClick: false,
      rate: 1.2,
      volume: 0.75
    }
  });

  assert.equal(h.elements.get("enabled").checked, false);
  assert.equal(h.elements.get("speakOut").checked, true);
  assert.equal(h.elements.get("useMistral").checked, false);
  assert.equal(h.elements.get("radioFilter").checked, true);
  assert.equal(h.elements.get("radioClick").checked, false);
  assert.equal(h.elements.get("rateVal").textContent, "1.20x");
  assert.equal(h.elements.get("volumeVal").textContent, "75%");

  h.elements.get("enabled").checked = true;
  await h.elements.get("enabled").dispatch("change");

  h.elements.get("rate").value = "1.1";
  await h.elements.get("rate").dispatch("input");

  assert.equal(h.syncSetCalls.length, 2);
  assert.equal(h.syncSetCalls[0].enabled, true);
  assert.equal("mistralApiKey" in h.syncSetCalls[0], false);
  assert.equal(h.syncSetCalls[1].rate, 1.1);
  assert.equal(h.elements.get("rateVal").textContent, "1.10x");
});

test("initPopup displays Mistral API key status from chrome.storage.local and updates on change", () => {
  const missingHarness = createHarness({ localData: { mistralApiKey: "   " } });
  assert.equal(missingHarness.elements.get("apiKeyStatus").textContent, "Not configured");
  assert.equal(missingHarness.elements.get("apiKeyStatus").classList.contains("is-configured"), false);

  missingHarness.emitStorageChange(
    { mistralApiKey: { oldValue: "", newValue: "sk-test-123" } },
    "local"
  );
  assert.equal(missingHarness.elements.get("apiKeyStatus").textContent, "Configured");
  assert.equal(missingHarness.elements.get("apiKeyStatus").classList.contains("is-configured"), true);

  const configuredHarness = createHarness({ localData: { mistralApiKey: "sk-live" } });
  assert.equal(configuredHarness.elements.get("apiKeyStatus").textContent, "Configured");
});

test("Voice & API Settings button opens extension options page", async () => {
  const h = createHarness();
  await h.elements.get("settingsBtn").dispatch("click");
  assert.equal(h.openOptionsCalled, 1);
});

test("Test Radio sends selected voiceId to SYNTHESIZE, plays audio, and tracks sync voice updates", async () => {
  const h = createHarness({
    syncData: {
      pilotVoiceIds: ["custom_pilot_1", "custom_pilot_2"],
      rate: 1.15,
      volume: 0.8
    },
    sendMessageImpl: async () => ({ ok: true, audioBase64: "AAAA" })
  });

  await h.elements.get("testBtn").dispatch("click");

  assert.equal(h.sentMessages.length, 1);
  assert.deepEqual(h.sentMessages[0], {
    type: "SYNTHESIZE",
    text: "Tower, Iceair three zero six ready to taxi.",
    callsign: "ICE306",
    isOut: false,
    voiceId: "custom_pilot_1",
    force: true
  });
  assert.equal(h.playedAudio.length, 1);
  assert.equal(h.playedAudio[0].src, "data:audio/mp3;base64,AAAA");
  assert.equal(h.playedAudio[0].volume, 0.8);
  assert.equal(h.playedAudio[0].playbackRate, 1.15);
  assert.equal(h.elements.get("testBtn").disabled, false);
  assert.equal(h.elements.get("testBtn").textContent, "Test Radio");

  h.emitStorageChange(
    { pilotVoiceIds: { oldValue: ["custom_pilot_1"], newValue: [] } },
    "sync"
  );
  await h.elements.get("testBtn").dispatch("click");
  assert.equal(h.sentMessages[1].voiceId, DEFAULT_PILOT_VOICES[0]);
});
