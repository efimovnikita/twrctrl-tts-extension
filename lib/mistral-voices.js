const MISTRAL_VOICES_URL = "https://api.mistral.ai/v1/audio/voices";
const PAGE_LIMIT = 25;
const MAX_PAGES = 100;

function normalizeVoiceType(raw) {
  if (raw?.type === "custom" || raw?.custom === true || raw?.is_custom === true) {
    return "custom";
  }
  return "preset";
}

function normalizeLanguage(raw) {
  if (typeof raw?.language === "string" && raw.language.trim()) {
    return raw.language.trim();
  }
  if (Array.isArray(raw?.languages) && typeof raw.languages[0] === "string") {
    return raw.languages[0].trim();
  }
  return "";
}

/**
 * Normalize a raw voice object from the Mistral API into a uniform shape.
 */
export function normalizeVoice(raw) {
  const slug = typeof raw?.slug === "string" ? raw.slug.trim() : "";
  const rawId = typeof raw?.id === "string" ? raw.id.trim() : "";
  const id = slug || rawId;
  if (!id) return null;

  const name = typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim() : id;
  const gender = typeof raw?.gender === "string" ? raw.gender.trim() : "";

  return {
    id,
    name,
    type: normalizeVoiceType(raw),
    gender,
    language: normalizeLanguage(raw)
  };
}

function formatHttpError(status, detail) {
  const suffix = detail ? `: ${detail}` : "";
  if (status === 401 || status === 403) {
    return `Mistral API rejected the API key (HTTP ${status})${suffix}`;
  }
  if (status === 429) {
    return `Mistral API rate limit exceeded (HTTP 429)${suffix}`;
  }
  return `Mistral API error (HTTP ${status})${suffix}`;
}

/**
 * Fetch all preset and custom voices from Mistral API using offset pagination.
 */
export async function fetchAllVoices(apiKey, fetchFn = globalThis.fetch) {
  const trimmedKey = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!trimmedKey) {
    throw new Error("Mistral API key is required.");
  }

  const voices = [];
  const seenIds = new Set();

  for (let page = 0; page < MAX_PAGES; page++) {
    const offset = page * PAGE_LIMIT;
    const url = `${MISTRAL_VOICES_URL}?limit=${PAGE_LIMIT}&offset=${offset}`;
    const res = await fetchFn(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${trimmedKey}`
      }
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(formatHttpError(res.status, detail.trim()));
    }

    const data = await res.json();
    const rawItems = Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data)
          ? data
          : [];

    if (rawItems.length === 0) {
      break;
    }

    let addedOnPage = 0;
    for (const raw of rawItems) {
      const normalized = normalizeVoice(raw);
      if (!normalized || seenIds.has(normalized.id)) continue;
      seenIds.add(normalized.id);
      voices.push(normalized);
      addedOnPage++;
    }

    if (rawItems.length < PAGE_LIMIT || addedOnPage === 0) {
      break;
    }
  }

  return voices;
}
