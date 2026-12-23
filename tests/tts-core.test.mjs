import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_ATC_VOICE_ID,
  DEFAULT_PILOT_VOICES,
  DEFAULT_SYNC_SETTINGS,
  DEFAULT_LOCAL_SETTINGS,
  createVoiceAssigner,
  normalizeTransmissionText,
  insertPauseTags,
  decorateWithEmotion
} from "../lib/tts-core.mjs";

test("exports expected public defaults without personal UUID", () => {
  assert.equal(DEFAULT_ATC_VOICE_ID, "en_paul_confident");
  assert.deepEqual(DEFAULT_PILOT_VOICES, [
    "voice_478",
    "voice_3150",
    "gb_jane_neutral",
    "gb_oliver_neutral"
  ]);
  assert.equal(DEFAULT_SYNC_SETTINGS.atcVoiceId, "en_paul_confident");
  assert.deepEqual(DEFAULT_SYNC_SETTINGS.pilotVoiceIds, DEFAULT_PILOT_VOICES);
  assert.equal("mistralApiKey" in DEFAULT_SYNC_SETTINGS, false);
  assert.equal(DEFAULT_LOCAL_SETTINGS.mistralApiKey, "");
});

test("VoiceAssigner returns configured ATC voice or falls back to default", () => {
  const custom = createVoiceAssigner({ atcVoiceId: "custom_atc", randomFn: () => 0 });
  assert.equal(custom.pickVoiceId("ICE306", true), "custom_atc");
  assert.equal(custom.pickVoiceId("", true), "custom_atc");

  const emptyAtc = createVoiceAssigner({ atcVoiceId: "   ", randomFn: () => 0 });
  assert.equal(emptyAtc.pickVoiceId("ICE306", true), DEFAULT_ATC_VOICE_ID);
});

test("VoiceAssigner assigns sticky round-robin voices per callsign regardless of case/whitespace", () => {
  const assigner = createVoiceAssigner({
    pilotVoiceIds: ["v1", "v2", "v3"],
    randomFn: () => 0.4 // floor(0.4 * 3) = 1 -> starts at "v2"
  });

  assert.equal(assigner.pickVoiceId("ice306", false), "v2");
  assert.equal(assigner.pickVoiceId(" ICE306 ", false), "v2"); // sticky
  assert.equal(assigner.pickVoiceId("BAW12", false), "v3");
  assert.equal(assigner.pickVoiceId("DLH400", false), "v1");
  assert.equal(assigner.pickVoiceId("AFR99", false), "v2"); // wraps around
  assert.equal(assigner.pickVoiceId("baw12", false), "v3"); // still sticky
});

test("VoiceAssigner falls back to DEFAULT_PILOT_VOICES when pilotVoiceIds is empty or invalid", () => {
  for (const invalid of [undefined, null, [], ["", "   "], "not-an-array", [123, null]]) {
    const assigner = createVoiceAssigner({ pilotVoiceIds: invalid, randomFn: () => 0 });
    assert.equal(assigner.pickVoiceId("CS1", false), DEFAULT_PILOT_VOICES[0]);
    assert.equal(assigner.pickVoiceId("CS2", false), DEFAULT_PILOT_VOICES[1]);
  }
});

test("VoiceAssigner resetSession clears callsign mapping and re-seeds start index", () => {
  let rand = 0;
  const assigner = createVoiceAssigner({
    pilotVoiceIds: ["v1", "v2", "v3"],
    randomFn: () => rand
  });

  assert.equal(assigner.pickVoiceId("ICE306", false), "v1");
  rand = 0.7; // floor(0.7 * 3) = 2 -> "v3"
  assigner.resetSession();
  assert.equal(assigner.pickVoiceId("ICE306", false), "v3");
});

test("VoiceAssigner updateConfig updates ATC voice and pilot pool for new callsigns", () => {
  const assigner = createVoiceAssigner({
    atcVoiceId: "atc_1",
    pilotVoiceIds: ["v1", "v2"],
    randomFn: () => 0
  });

  assert.equal(assigner.pickVoiceId("ICE306", false), "v1");

  assigner.updateConfig({ atcVoiceId: "atc_2", pilotVoiceIds: ["p1", "p2"] });
  assert.equal(assigner.pickVoiceId("ICE306", true), "atc_2");
  assert.equal(assigner.pickVoiceId("ICE306", false), "v1"); // existing session callsign stays sticky
  assert.equal(assigner.pickVoiceId("NEW99", false), "p2"); // index 1 % 2 -> p2

  assigner.updateConfig({ pilotVoiceIds: [] });
  assert.equal(assigner.pickVoiceId("NEW100", false), DEFAULT_PILOT_VOICES[2]);
});

test("normalizeTransmissionText replaces hyphens and collapses whitespace before punctuation", () => {
  assert.equal(
    normalizeTransmissionText("  Iceair   three-zero-six ,  cleared   for takeoff ! "),
    "Iceair three zero six, cleared for takeoff!"
  );
  assert.equal(normalizeTransmissionText("Hold-short runway 27 ."), "Hold short runway 27.");
  assert.equal(normalizeTransmissionText(null), "");
  assert.equal(normalizeTransmissionText(undefined), "");
});

test("decorateWithEmotion applies urgent/tense fast tags for urgent ATC and Pilot phrases", () => {
  const urgentPhrases = [
    "Go around, runway occupied!",
    "Going around!",
    "Reject takeoff immediately",
    "Stop immediately, hold position",
    "Expedite vacating runway 27",
    "Unable to comply"
  ];

  for (const phrase of urgentPhrases) {
    assert.equal(
      decorateWithEmotion(phrase, "ICE306", true),
      `[emotion=urgent][pace=fast] ${phrase}`
    );
    assert.equal(
      decorateWithEmotion(phrase, "ICE306", false),
      `[emotion=tense][pace=fast] ${phrase}`
    );
  }
});

test("decorateWithEmotion applies confident/moderate for normal ATC and deterministic emotion for Pilot", () => {
  assert.equal(
    decorateWithEmotion("Cleared for takeoff runway 27", "ICE306", true),
    "[emotion=confident][pace=moderate] Cleared for takeoff runway 27"
  );

  const pilotA1 = decorateWithEmotion("Ready for departure", "ICE306", false);
  const pilotA2 = decorateWithEmotion("Roger, cleared for takeoff", " ice306 ", false);
  const matchA1 = pilotA1.match(/^\[emotion=([a-z]+)\]\[pace=moderate\] /);
  const matchA2 = pilotA2.match(/^\[emotion=([a-z]+)\]\[pace=moderate\] /);
  assert.ok(matchA1, "expected emotion and pace prefix for Pilot");
  assert.equal(matchA1[1], matchA2[1], "same callsign should keep deterministic emotion");

  const emptyCallsign = decorateWithEmotion("Say again", "", false);
  assert.equal(emptyCallsign, "[emotion=calm][pace=moderate] Say again");
});

test("insertPauseTags inserts [pause] at sentence boundaries while preserving decimals and existing tags", () => {
  assert.equal(
    insertPauseTags("Iceair three zero six, wind 270 at 10 knots. Cleared for takeoff runway 27."),
    "Iceair three zero six, wind 270 at 10 knots. [pause] Cleared for takeoff runway 27."
  );
  assert.equal(
    insertPauseTags("Contact departure on 121.5. Good day! Altimeter 29.92? Confirm."),
    "Contact departure on 121.5. [pause] Good day! [pause] Altimeter 29.92? [pause] Confirm."
  );
  assert.equal(
    insertPauseTags("Cleared for takeoff runway 27."),
    "Cleared for takeoff runway 27."
  );
  assert.equal(insertPauseTags("Altimeter 29.92, runway 27 cleared to land."), "Altimeter 29.92, runway 27 cleared to land.");
  assert.equal(insertPauseTags("Go around! Runway occupied.", { urgent: true }), "Go around! Runway occupied.");
  assert.equal(insertPauseTags(null), "");
  assert.equal(insertPauseTags(undefined), "");

  // Idempotent and preserves explicit inline Voxtral tags
  const withPause = insertPauseTags("Hold short runway 27. Traffic on final.");
  assert.equal(insertPauseTags(withPause), withPause);
  assert.equal(
    insertPauseTags("Standby. [pause=long] Cleared to land."),
    "Standby. [pause=long] Cleared to land."
  );
});

test("decorateWithEmotion adds [pause] between sentences for normal transmissions and omits it for urgent ones", () => {
  assert.equal(
    decorateWithEmotion("Wind 270 at 10 knots. Cleared for takeoff runway 27.", "ICE306", true),
    "[emotion=confident][pace=moderate] Wind 270 at 10 knots. [pause] Cleared for takeoff runway 27."
  );

  const pilotMulti = decorateWithEmotion("Holding short runway 27. Ready for departure.", "ICE306", false);
  assert.match(
    pilotMulti,
    /^\[emotion=[a-z]+\]\[pace=moderate\] Holding short runway 27\. \[pause\] Ready for departure\.$/
  );

  assert.equal(
    decorateWithEmotion("Go around! Runway occupied.", "ICE306", true),
    "[emotion=urgent][pace=fast] Go around! Runway occupied."
  );
  assert.equal(
    decorateWithEmotion("Stop immediately. Hold position.", "ICE306", false),
    "[emotion=tense][pace=fast] Stop immediately. Hold position."
  );
});
