# Split Storage Between Local and Sync

- Status: accepted

Use `chrome.storage.local` for the Mistral API key and any cached voice catalog, and `chrome.storage.sync` for lightweight user preferences (toggles, rate, volume, and selected voice IDs).

`chrome.storage.sync` replicates data to the user's Google account and enforces an 8 KB per-item quota, which is unsuitable for secrets and large API payloads. Keeping preferences in `sync` preserves cross-device setup while keeping credentials and voice metadata strictly local.
