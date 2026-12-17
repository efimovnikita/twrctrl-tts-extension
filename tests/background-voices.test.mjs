import test from "node:test";
import assert from "node:assert/strict";

import { fetchAndCacheVoices } from "../background.js";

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
