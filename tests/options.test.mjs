import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_ATC_VOICE_ID, DEFAULT_PILOT_VOICES } from "../lib/tts-core.mjs";
import { initOptions } from "../options.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function createFakeElement(tagName, id = "") {
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  const dataset = {};
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    type: "",
    name: "",
    value: "",
    checked: false,
    disabled: false,
    textContent: "",
    children,
    dataset,
    className: "",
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
    appendChild(child) {
      children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      children.push(...nodes);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async dispatch(type) {
      for (const fn of listeners.get(type) ?? []) {
        await fn({ target: el });
      }
    }
  };
  return el;
}

function findElements(root, predicate, acc = []) {
  if (predicate(root)) acc.push(root);
  for (const child of root.children ?? []) {
    findElements(child, predicate, acc);
  }
  return acc;
}

function collectText(root) {
  let out = root.textContent || "";
  for (const child of root.children ?? []) {
    out += " " + collectText(child);
  }
  return out;
}

function createHarness({ syncData = {}, localData = {}, sendMessageImpl } = {}) {
  const ids = [
    "apiKeyInput",
    "saveKeyBtn",
    "loadVoicesBtn",
    "apiKeyFeedback",
    "voiceSearch",
    "voiceTypeFilter",
    "cacheStatus",
    "voiceList",
    "selectionSummary",
    "voiceSaveStatus",
    "saveVoicesBtn",
    "resetDefaultsBtn"
  ];
  const elements = new Map(ids.map((id) => [id, createFakeElement("div", id)]));
  elements.get("voiceTypeFilter").value = "all";

  const syncSetCalls = [];
  const localSetCalls = [];
  const sentMessages = [];
  const playedAudio = [];

  const chrome = {
    storage: {
      sync: {
        get(defaults, cb) {
          cb({ ...defaults, ...syncData });
        },
        set(payload, cb) {
          syncSetCalls.push(payload);
          cb?.();
        }
      },
      local: {
        get(defaults, cb) {
          cb({ ...defaults, ...localData });
        },
        set(payload, cb) {
          localSetCalls.push(payload);
          cb?.();
        }
      }
    },
    runtime: {
      async sendMessage(msg) {
        sentMessages.push(msg);
        if (sendMessageImpl) return sendMessageImpl(msg);
        return { ok: true, voices: [], updatedAt: Date.now() };
      }
    }
  };

  class FakeAudio {
    constructor(src) {
      this.src = src;
    }
    async play() {
      playedAudio.push(this.src);
    }
  }

  const document = {
    getElementById(id) {
      return elements.get(id) ?? null;
    },
    createElement(tag) {
      return createFakeElement(tag);
    }
  };

  initOptions({ document, chrome, Audio: FakeAudio });

  return {
    elements,
    syncSetCalls,
    localSetCalls,
    sentMessages,
    playedAudio
  };
}

test("manifest.json configures options_ui with open_in_tab: true and options.html uses English UI", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "manifest.json"), "utf8"));
  assert.deepEqual(manifest.options_ui, {
    page: "options.html",
    open_in_tab: true
  });

  const html = fs.readFileSync(path.join(repoRoot, "options.html"), "utf8");
  assert.match(html, /<html lang="en">/);
  assert.match(html, /Load Voices/);
  assert.match(html, /Pilot Voice Pool/);
  assert.match(html, /Reset to Defaults/);
  assert.doesNotMatch(html, /[А-Яа-яЁё]/);
});

test("initOptions renders cachedVoices from chrome.storage.local and filters them on search", async () => {
  const cachedVoices = [
    { id: "en_paul_confident", name: "Paul (Confident)", type: "preset", gender: "male", language: "en" },
    { id: "custom_tower", name: "Tower Custom", type: "custom", gender: "female", language: "en-GB" }
  ];
  const { elements } = createHarness({
    localData: {
      mistralApiKey: "sk-local-123",
      cachedVoices,
      cachedVoicesUpdatedAt: 1734410000000
    }
  });

  assert.equal(elements.get("apiKeyInput").value, "sk-local-123");
  const voiceList = elements.get("voiceList");
  assert.equal(voiceList.children.length, 2);

  const firstRowText = collectText(voiceList.children[0]);
  assert.match(firstRowText, /Paul \(Confident\)/);
  assert.match(firstRowText, /preset/i);
  assert.match(firstRowText, /en/i);
  assert.match(firstRowText, /male/i);

  const searchEl = elements.get("voiceSearch");
  searchEl.value = "tower";
  await searchEl.dispatch("input");
  assert.equal(voiceList.children.length, 1);
  assert.match(collectText(voiceList.children[0]), /Tower Custom/);

  searchEl.value = "";
  await searchEl.dispatch("input");
  const filterEl = elements.get("voiceTypeFilter");
  filterEl.value = "custom";
  await filterEl.dispatch("change");
  assert.equal(voiceList.children.length, 1);
  assert.match(collectText(voiceList.children[0]), /Tower Custom/);
});

test("initOptions saves mistralApiKey only to chrome.storage.local and loads voices via FETCH_VOICES", async () => {
  const fetched = [
    { id: "voice_a", name: "Voice A", type: "preset", gender: "female", language: "en" },
    { id: "voice_b", name: "Voice B", type: "custom", gender: "male", language: "fr" }
  ];
  const { elements, localSetCalls, syncSetCalls, sentMessages } = createHarness({
    sendMessageImpl: async (msg) => {
      if (msg.type === "FETCH_VOICES") {
        return { ok: true, voices: fetched, updatedAt: 1734410005000 };
      }
      return { ok: true };
    }
  });

  const apiKeyInput = elements.get("apiKeyInput");
  apiKeyInput.value = "  sk-new-key  ";
  await elements.get("saveKeyBtn").dispatch("click");

  assert.deepEqual(localSetCalls, [{ mistralApiKey: "sk-new-key" }]);
  assert.equal(syncSetCalls.length, 0);

  await elements.get("loadVoicesBtn").dispatch("click");
  assert.equal(sentMessages.length, 1);
  assert.deepEqual(sentMessages[0], { type: "FETCH_VOICES", apiKey: "sk-new-key" });
  assert.equal(elements.get("voiceList").children.length, 2);
});

test("initOptions previews a voice via SYNTHESIZE and plays audio", async () => {
  const { elements, sentMessages, playedAudio } = createHarness({
    localData: {
      cachedVoices: [
        { id: "voice_preview_1", name: "Preview One", type: "preset", gender: "", language: "en" }
      ],
      cachedVoicesUpdatedAt: 1734410000000
    },
    sendMessageImpl: async (msg) => {
      if (msg.type === "SYNTHESIZE") {
        return { ok: true, audioBase64: "ZmFrZV9tcDM=", voiceId: msg.voiceId };
      }
      return { ok: true };
    }
  });

  const previewBtns = findElements(
    elements.get("voiceList"),
    (el) => el.dataset?.action === "preview"
  );
  assert.equal(previewBtns.length, 1);

  await previewBtns[0].dispatch("click");
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].type, "SYNTHESIZE");
  assert.equal(sentMessages[0].voiceId, "voice_preview_1");
  assert.equal(sentMessages[0].requireMistral, true);
  assert.equal(sentMessages[0].force, true);
  assert.deepEqual(playedAudio, ["data:audio/mp3;base64,ZmFrZV9tcDM="]);
});

test("initOptions preview forwards unsaved apiKey input and displays Mistral preview errors", async () => {
  const { elements, sentMessages } = createHarness({
    localData: {
      mistralApiKey: "",
      cachedVoices: [
        { id: "voice_478", name: "Sheila", type: "preset", gender: "female", language: "en" }
      ],
      cachedVoicesUpdatedAt: 1734410000000
    },
    sendMessageImpl: async () => ({
      ok: false,
      error: "Mistral TTS HTTP 404: Voice not found"
    })
  });

  elements.get("apiKeyInput").value = "  sk-unsaved-key  ";
  const previewBtns = findElements(
    elements.get("voiceList"),
    (el) => el.dataset?.action === "preview"
  );
  await previewBtns[0].dispatch("click");

  assert.equal(sentMessages[0].apiKey, "sk-unsaved-key");
  assert.equal(sentMessages[0].requireMistral, true);
  assert.equal(elements.get("voiceSaveStatus").textContent, "Mistral TTS HTTP 404: Voice not found");
  assert.equal(elements.get("voiceSaveStatus").classList.contains("is-error"), true);
});

test("initOptions enforces >= 1 Pilot voice, saves to sync, and resets to public defaults", async () => {
  const cachedVoices = [
    { id: "en_paul_confident", name: "Paul", type: "preset", gender: "male", language: "en" },
    { id: "voice_478", name: "Pilot 1", type: "preset", gender: "male", language: "en" },
    { id: "custom_atc", name: "Custom ATC", type: "custom", gender: "male", language: "en" }
  ];
  const { elements, syncSetCalls } = createHarness({
    syncData: {
      atcVoiceId: "en_paul_confident",
      pilotVoiceIds: ["voice_478"]
    },
    localData: {
      cachedVoices,
      cachedVoicesUpdatedAt: 1734410000000
    }
  });

  const voiceList = elements.get("voiceList");
  const pilotCheckboxes = findElements(
    voiceList,
    (el) => el.type === "checkbox" && el.dataset?.role === "pilot"
  );
  const atcRadios = findElements(
    voiceList,
    (el) => el.type === "radio" && el.dataset?.role === "atc"
  );

  // Uncheck the only selected pilot voice -> saving should be blocked
  const pilot478 = pilotCheckboxes.find((el) => el.value === "voice_478");
  pilot478.checked = false;
  await pilot478.dispatch("change");

  await elements.get("saveVoicesBtn").dispatch("click");
  assert.equal(syncSetCalls.length, 0);
  assert.match(elements.get("voiceSaveStatus").textContent, /at least 1/i);

  // Re-check a pilot voice and switch ATC to custom_atc -> save succeeds
  pilot478.checked = true;
  await pilot478.dispatch("change");
  const atcCustom = atcRadios.find((el) => el.value === "custom_atc");
  atcCustom.checked = true;
  await atcCustom.dispatch("change");

  await elements.get("saveVoicesBtn").dispatch("click");
  assert.deepEqual(syncSetCalls, [
    {
      atcVoiceId: "custom_atc",
      pilotVoiceIds: ["voice_478"]
    }
  ]);

  // Reset to defaults restores DEFAULT_ATC_VOICE_ID and DEFAULT_PILOT_VOICES
  await elements.get("resetDefaultsBtn").dispatch("click");
  assert.deepEqual(syncSetCalls[1], {
    atcVoiceId: DEFAULT_ATC_VOICE_ID,
    pilotVoiceIds: DEFAULT_PILOT_VOICES
  });
});

test("initOptions groups selected ATC and Pilot Pool voices at the top on load and after saving", async () => {
  const { elements } = createHarness({
    syncData: {
      atcVoiceId: "v_atc",
      pilotVoiceIds: ["v_pilot"]
    },
    localData: {
      cachedVoices: [
        { id: "v_other_1", name: "Alpha", type: "preset" },
        { id: "v_pilot", name: "Bravo Pilot", type: "preset" },
        { id: "v_other_2", name: "Charlie", type: "preset" },
        { id: "v_atc", name: "Delta ATC", type: "custom" }
      ]
    }
  });

  const getRowIds = () =>
    elements
      .get("voiceList")
      .children.map((row) =>
        findElements(row, (el) => el.dataset?.action === "preview")[0]?.dataset?.voiceId
      );

  // Selected ATC first, then selected Pilot Pool, then remaining voices in original order
  assert.deepEqual(getRowIds(), ["v_atc", "v_pilot", "v_other_1", "v_other_2"]);
  assert.match(elements.get("selectionSummary").textContent, /^ATC: Delta ATC \|/);

  // Select v_other_2 for Pilot Pool and save -> v_other_2 moves to the top group
  const pilotOther2 = findElements(
    elements.get("voiceList"),
    (el) => el.type === "checkbox" && el.value === "v_other_2"
  )[0];
  pilotOther2.checked = true;
  await pilotOther2.dispatch("change");

  // Should not jump while still editing before Save
  assert.deepEqual(getRowIds(), ["v_atc", "v_pilot", "v_other_1", "v_other_2"]);

  await elements.get("saveVoicesBtn").dispatch("click");
  assert.deepEqual(getRowIds(), ["v_atc", "v_pilot", "v_other_2", "v_other_1"]);
});
