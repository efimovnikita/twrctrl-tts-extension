import test from "node:test";
import assert from "node:assert/strict";

import {
  MISTRAL_MODEL,
  fetchAndCacheVoices,
  handleSynthesizeRequest,
  synthesizeMistral
} from "../background.js";

test("fetchAndCacheVoices uses provided apiKey or falls back to localStorage, caches voices with timestamp", async () => {
  const localWrites = [];
  const fakeStorageLocal = {
    set(payload, cb) {
      localWrites.push(payload);
      cb?.();
    }
  };

  const fetchFn = async (url) => ({
    ok: true,
    status: 200,
    async json() {
      return {
        items: [{ id: "en_paul_confident", name: "Paul (Confident)", type: "preset" }]
      };
    }
  });

  const result = await fetchAndCacheVoices({
    apiKey: "sk-override",
    fallbackApiKey: "sk-stored",
    storageLocal: fakeStorageLocal,
    fetchFn,
    nowFn: () => 1734410000000
  });

  assert.equal(result.ok, true);
  assert.equal(result.updatedAt, 1734410000000);
  assert.equal(result.voices.length, 1);
  assert.equal(result.voices[0].id, "en_paul_confident");
  assert.deepEqual(localWrites, [
    {
      cachedVoices: result.voices,
      cachedVoicesUpdatedAt: 1734410000000
    }
  ]);
});

test("fetchAndCacheVoices returns ok:false with error message when fetch fails", async () => {
  const result = await fetchAndCacheVoices({
    apiKey: "",
    fallbackApiKey: "",
    storageLocal: { set() {} },
    fetchFn: async () => {
      throw new Error("should not run");
    }
  });

  assert.equal(result.ok, false);
  assert.match(result.error, /API key/i);
});

test("synthesizeMistral uses voxtral-mini-tts-3-1 and sends decorated input with pause tags", async () => {
  assert.equal(MISTRAL_MODEL, "voxtral-mini-tts-3-1");

  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      async json() {
        return { audio_data: "bW9ja19tcDM=" };
      }
    };
  };

  const result = await synthesizeMistral(
    "Wind 270 at 10. Cleared for takeoff runway 27.",
    "ICE306",
    true,
    "en_paul_confident",
    { apiKey: "sk-test-31", fetchFn }
  );

  assert.deepEqual(result, { audioBase64: "bW9ja19tcDM=", voiceId: "en_paul_confident" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.mistral.ai/v1/audio/speech");
  assert.equal(calls[0].init.headers.Authorization, "Bearer sk-test-31");
  assert.deepEqual(calls[0].body, {
    model: "voxtral-mini-tts-3-1",
    input: "[emotion=confident][pace=moderate] Wind 270 at 10. [pause] Cleared for takeoff runway 27.",
    voice_id: "en_paul_confident",
    response_format: "mp3"
  });
});

test("handleSynthesizeRequest uses msg.apiKey for Options preview and returns error without fallback when requireMistral is true", async () => {
  let receivedApiKey = "";
  let fallbackCalled = false;

  const okResp = await handleSynthesizeRequest(
    {
      type: "SYNTHESIZE",
      text: "Tower, Iceair three zero six ready for departure.",
      callsign: "ICE306",
      isOut: false,
      voiceId: "voice_478",
      apiKey: "sk-unsaved-input",
      requireMistral: true,
      force: true
    },
    {
      getSyncSettings: () => ({ enabled: true, useMistral: false }),
      getStoredApiKey: () => "",
      synthesizeFn: async (_text, _cs, _isOut, voiceId, { apiKey }) => {
        receivedApiKey = apiKey;
        return { audioBase64: "bW9jaw==", voiceId };
      },
      fallbackFn: async () => {
        fallbackCalled = true;
      },
      warnFn: () => {}
    }
  );

  assert.equal(receivedApiKey, "sk-unsaved-input");
  assert.equal(fallbackCalled, false);
  assert.deepEqual(okResp, { ok: true, audioBase64: "bW9jaw==", voiceId: "voice_478" });

  const errResp = await handleSynthesizeRequest(
    {
      type: "SYNTHESIZE",
      text: "Test",
      callsign: "ICE306",
      isOut: false,
      voiceId: "bad_voice",
      requireMistral: true,
      force: true
    },
    {
      getSyncSettings: () => ({ enabled: true, useMistral: true }),
      getStoredApiKey: () => "sk-stored",
      synthesizeFn: async () => {
        throw new Error("Mistral TTS HTTP 404: Voice not found");
      },
      fallbackFn: async () => {
        fallbackCalled = true;
      },
      warnFn: () => {}
    }
  );

  assert.equal(fallbackCalled, false);
  assert.deepEqual(errResp, { ok: false, error: "Mistral TTS HTTP 404: Voice not found" });
});

test("handleSynthesizeRequest falls back to browser TTS and includes mistralError for normal playback", async () => {
  let fallbackCalled = false;
  const resp = await handleSynthesizeRequest(
    {
      type: "SYNTHESIZE",
      text: "Cleared to land",
      callsign: "ICE306",
      isOut: true,
      voiceId: "en_paul_confident"
    },
    {
      getSyncSettings: () => ({ enabled: true, useMistral: true }),
      getStoredApiKey: () => "sk-stored",
      synthesizeFn: async () => {
        throw new Error("Mistral TTS HTTP 500: Upstream error");
      },
      fallbackFn: async () => {
        fallbackCalled = true;
      },
      warnFn: () => {}
    }
  );

  assert.equal(fallbackCalled, true);
  assert.deepEqual(resp, {
    ok: true,
    fallbackUsed: true,
    mistralError: "Mistral TTS HTTP 500: Upstream error"
  });
});
