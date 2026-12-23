import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.length >= 24, `PNG too small: ${filePath}`);
  assert.ok(buf.subarray(0, 8).equals(pngSig), `Invalid PNG signature: ${filePath}`);
  const ihdrType = buf.subarray(12, 16).toString("ascii");
  assert.equal(ihdrType, "IHDR", `Missing IHDR chunk: ${filePath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test("manifest.json declares 16, 48, and 128 icons and all PNG files match dimensions", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8")
  );

  assert.ok(manifest.icons && typeof manifest.icons === "object", "manifest.icons missing");
  for (const size of ["16", "48", "128"]) {
    const relPath = manifest.icons[size];
    assert.ok(relPath, `manifest.icons["${size}"] missing`);
    const absPath = path.join(rootDir, relPath);
    assert.ok(fs.existsSync(absPath), `Icon file missing: ${relPath}`);
    const dims = readPngDimensions(absPath);
    const expected = Number(size);
    assert.deepEqual(dims, { width: expected, height: expected });
  }
});

test("LICENSE exists with MIT license text", () => {
  const licensePath = path.join(rootDir, "LICENSE");
  assert.ok(fs.existsSync(licensePath), "LICENSE missing");
  const text = fs.readFileSync(licensePath, "utf8");
  assert.match(text, /MIT License/);
  assert.match(text, /Permission is hereby granted, free of charge/);
});

test("README.md exists and documents features, setup, Voice Pool, VHF, and CWS permissions/privacy", () => {
  const readmePath = path.join(rootDir, "README.md");
  assert.ok(fs.existsSync(readmePath), "README.md missing");
  const text = fs.readFileSync(readmePath, "utf8");
  assert.match(text, /TWRCTRL Radio TTS/);
  assert.match(text, /Mistral/i);
  assert.match(text, /voxtral-mini-tts-3-1/);
  assert.match(text, /Voice Pool/);
  assert.match(text, /VHF/);
  assert.match(text, /Permissions\s*&\s*Privacy/i);
  assert.match(text, /`storage`/);
  assert.match(text, /`tts`/);
  assert.match(text, /https:\/\/api\.mistral\.ai\/\*/);
  assert.match(text, /telemetry/i);
});

test("scripts/package.ps1 exists and includes all runtime JS/MJS imports", () => {
  const scriptPath = path.join(rootDir, "scripts", "package.ps1");
  assert.ok(fs.existsSync(scriptPath), "scripts/package.ps1 missing");
  const scriptText = fs.readFileSync(scriptPath, "utf8");
  for (const requiredFile of [
    "popup.js",
    "options.js",
    "lib/tts-core.js",
    "lib/tts-core.mjs",
    "lib/mistral-voices.js",
  ]) {
    assert.ok(
      scriptText.includes(requiredFile),
      `scripts/package.ps1 must include runtime file: ${requiredFile}`
    );
  }
});
