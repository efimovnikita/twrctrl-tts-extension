import test from "node:test";
import assert from "node:assert/strict";

import { fetchAllVoices, normalizeVoice } from "../lib/mistral-voices.js";

function makeJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
    async text() {
      return typeof body === "string" ? body : JSON.stringify(body);
    }
  };
}

test("fetchAllVoices rejects when API key is missing or blank", async () => {
  await assert.rejects(
    () => fetchAllVoices("", async () => {
      throw new Error("fetch should not be called");
    }),
    /API key/i
  );

  await assert.rejects(
    () => fetchAllVoices("   ", async () => {
      throw new Error("fetch should not be called");
    }),
    /API key/i
  );
});

test("fetchAllVoices paginates until partial page, merges preset/custom, and normalizes metadata", async () => {
  const requests = [];
  const page0 = Array.from({ length: 25 }, (_, i) => ({
    id: `preset_${i}`,
    name: `Preset ${i}`,
    type: i % 2 === 0 ? "preset" : "custom",
    gender: i === 0 ? "male" : undefined,
    language: i === 0 ? "en" : null
  }));
  const page1 = [
    {
      id: "custom_25",
      name: "Tower Custom",
      custom: true,
      languages: ["en", "fr"]
    },
    {
      id: "en_paul_confident"
    }
  ];

  const fetchFn = async (url, init) => {
    requests.push({ url, init });
    if (url.includes("offset=0")) {
      return makeJsonResponse({ items: page0 });
    }
    if (url.includes("offset=25")) {
      return makeJsonResponse({ items: page1 });
    }
    throw new Error(`Unexpected url: ${url}`);
  };

  const voices = await fetchAllVoices("sk-test-123", fetchFn);

  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, "https://api.mistral.ai/v1/audio/voices?limit=25&offset=0");
  assert.equal(requests[1].url, "https://api.mistral.ai/v1/audio/voices?limit=25&offset=25");
  assert.equal(requests[0].init.headers.Authorization, "Bearer sk-test-123");

  assert.equal(voices.length, 27);
  assert.deepEqual(voices[0], {
    id: "preset_0",
    name: "Preset 0",
    type: "preset",
    gender: "male",
    language: "en"
  });
  assert.deepEqual(voices[1], {
    id: "preset_1",
    name: "Preset 1",
    type: "custom",
    gender: "",
    language: ""
  });
  assert.deepEqual(voices[25], {
    id: "custom_25",
    name: "Tower Custom",
    type: "custom",
    gender: "",
    language: "en"
  });
  assert.deepEqual(voices[26], {
    id: "en_paul_confident",
    name: "en_paul_confident",
    type: "preset",
    gender: "",
    language: ""
  });
});

test("fetchAllVoices stops when a subsequent page is empty", async () => {
  const requests = [];
  const page0 = Array.from({ length: 25 }, (_, i) => ({
    id: `v_${i}`,
    name: `Voice ${i}`,
    type: "preset"
  }));

  const fetchFn = async (url) => {
    requests.push(url);
    if (url.includes("offset=0")) return makeJsonResponse({ items: page0 });
    if (url.includes("offset=25")) return makeJsonResponse({ items: [] });
    throw new Error(`Unexpected url: ${url}`);
  };

  const voices = await fetchAllVoices("sk-test", fetchFn);
  assert.equal(requests.length, 2);
  assert.equal(voices.length, 25);
});

test("fetchAllVoices surfaces clear errors on HTTP 401, 429, and 500", async () => {
  await assert.rejects(
    () => fetchAllVoices("sk-bad", async () => makeJsonResponse({ message: "Unauthorized" }, 401)),
    /401|invalid|unauthorized/i
  );

  await assert.rejects(
    () => fetchAllVoices("sk-rate", async () => makeJsonResponse({ detail: "Too Many Requests" }, 429)),
    /429|rate limit/i
  );

  await assert.rejects(
    () => fetchAllVoices("sk-err", async () => makeJsonResponse("Internal Server Error", 500)),
    /500/
  );
});

test("normalizeVoice prefers preset slug over UUID id and keeps id for custom voices", () => {
  assert.deepEqual(
    normalizeVoice({
      id: "550e8400-e29b-41d4-a716-446655440000",
      slug: "en_paul_confident",
      name: "Paul (Confident)",
      type: "preset",
      gender: "male",
      languages: ["en"]
    }),
    {
      id: "en_paul_confident",
      name: "Paul (Confident)",
      type: "preset",
      gender: "male",
      language: "en"
    }
  );

  assert.deepEqual(
    normalizeVoice({
      id: "9f8e7d6c-1111-2222-3333-444455556666",
      slug: null,
      name: "Tower Custom",
      type: "custom",
      languages: ["en-GB"]
    }),
    {
      id: "9f8e7d6c-1111-2222-3333-444455556666",
      name: "Tower Custom",
      type: "custom",
      gender: "",
      language: "en-GB"
    }
  );
});
