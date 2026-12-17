# TWRCTRL Radio TTS

A Chrome extension that observes live tower/pilot radio chat in TWRCTRL and speaks transmissions using Mistral Voxtral TTS with optional VHF radio filtering and PTT clicks.

## Language

**Transmission**:
A single spoken radio message corresponding to one `.chat-line` entry in the TWRCTRL chat log.
_Avoid_: Line, chat message, utterance

**ATC**:
The air traffic controller role representing outgoing transmissions (`.out`) from the user.
_Avoid_: Dispatcher, Out

**Pilot**:
An aircraft crew role representing incoming transmissions (`.in`) addressed to or responding to ATC.
_Avoid_: In

**Voice Pool**:
The configured collection of TTS voices from which voices are assigned to Pilots during a session.
_Avoid_: Voice list, voice array
