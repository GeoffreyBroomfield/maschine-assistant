# Maschine Assistant — next app ideas

Draft while the SD card was being staged, 2026-12-26. Not committed. Ranked by leverage and
how close they are to what the MCP actually exposes.

## 1. Card & Backup Manager (highest leverage, directly from this migration)

A **Card** tab that treats the SD card as a first-class thing rather than a side effect.

- Show the card label, filesystem, capacity, used/free, file count, and the biggest top-level
  folders (`Native Instruments`, expansions, projects, user content).
- Show installed content from `nipkg.db` and its size, so it is obvious what the 44 GB is.
- **Stage card to Mac** over SSH with a real progress bar, current rate and ETA; verify file
  count, total bytes, and a sample checksum set.
- Guided swap: tell the user when to power down, then when the new card is detected, verify it
  is exFAT, the expected capacity, and the label is `Maschine+`, and copy the staged tree back.
- Optional scheduled/card-level snapshots, not just the open project snapshot.
- Stretch: card health / wear data if the card exposes it; otherwise free-space warning in the
  footer.

Why: today's problem was a 6–7 hour manual dance plus a reader purchase. The unit is already a
reader over USB; that should be one button. The app already knows SSH, temp-file uploads and the
card mount path.

## 2. Stems + MIDI export bundle

The bounce macro already flattens sections/patterns into song-length event data. Add **Export
MIDI** beside **Bounce Stems**: one `.mid` per group (or all groups in one `.mid`), with the
same section repeats/truncation and tempo, written next to the WAVs. The DAW then gets stems
*and* the arrangement.

- Reuse the existing flatten step and `get_events`.
- Optional: a `manifest.json` mapping group/sound/MIDI file.
- This is a small step from what is already built and very high value for Studio One/FL.

## 3. Pad routing and sends panel

The Kit tab already maps level/pan/tune/envelope. Add the rest of `get_sound_routing`:

- audio output destination, level, pan, mute;
- AUX 1 / AUX 2 destination, level, pre/post;
- audio input source/gain; MIDI in/out when useful.

Keep choke out of the UI — MCP still has no choke parameter. This makes the Kit tab match the
unit's mixer pages and avoids a trip to the hardware screen.

## 4. Piano Roll playhead + real modulation lane

- Live playhead/follow on the roll, like the Arranger.
- Pick an automatable parameter and show its modulation steps as a proper lane aligned with the
  notes (the Synth tab's lane is useful but cramped).
- Drag/add/remove steps; vertical scale −1..1; preserve Maschine's return-to-zero steps.
- This turns the current modulation editor into an arrangement tool rather than a diagnostic.

Modulation is per focused pattern, not song-level automation; the lane should grow with the
project only if MCP grows that capability.

## 5. Live performance / jam view

Big pads for scenes/sections, transport, and parameter snapshots, built on
`edit_scene`/`edit_pattern` focus, `get_transport`, `get_perform_settings` and
`set_perform_settings`. Think a second screen for the Maschine's scene pads:

- quantized scene/section changes using `perform_grid`/`retrigger`;
- snapshot recall with morph and a visible "next snapshot" cue;
- big start/stop and current-position readout;
- no new MCP primitives required.

## 6. Project and sample-drift report

Read-only report before a session: missing samples, duplicate sample files, unused user
samples, projects with no matching kits, content taking the most space. Could share the Card
tab's code.

- Use the `.mxprj` path scan and `get_sampler` for missing sample paths.
- A "safe cleanup" mode with a dry run first; never delete without an explicit list.
- This is the practical companion to a 64 GB card.

## 7. Pattern/kit clip library across projects

Save selected patterns/kit recipes to local `.maschine`-style bundles and paste them into a
different project. The app already reads/writes notes, groups and kit recipes; project
switching would need `save_project`/`load_project` with backups. This is a bigger lift and
should wait until the restoration path is boring.

## 8. Studio handoff presets

Remember where stems/MIDI/kit exports go and optionally create a DAW-friendly folder tree
(`Project/Stems`, `Project/MIDI`, `Project/Kit`). Could feed a "Bounce to Studio One" preset
without claiming direct DAW integration. Lower effort than a plugin.

## Future state: single-cable USB audio monitor

A global Mac-audio monitor/mix path on the Maschine+ itself: plug the USB cable in, have the
Mac see a class-compliant audio interface, and switch/mix Mac playback into the Maschine
outputs without opening the sampling screen. This is the Fantom-G-style behaviour; the
MCP/MPC workflow is sample-only, not a global monitor.

What it needs, in order:

1. A **UAC2 gadget function** on the Maschine+ (kernel modules `usb_f_uac2.ko`, `g_audio.ko`,
   `u_audio.ko` are present but unloaded; add it to the active composite gadget, re-enumerate,
   keep network + MIDI alongside it).
2. A routing path from the gadget's capture stream into the Maschine audio engine or to the
   hardware outputs. If the engine cannot select a new ALSA input, a network/VST bridge inside
   Maschine is the fallback.
3. A small **Monitor** page/knob (Lua page or app control) with Mac-vs-internal mix, level and
   mute, available regardless of the sampling screen.

This is a future-state OS experiment with real risk to the USB link and no guarantee the closed
Maschine engine will take the extra input. It is the clearest answer to "as much as possible
over one cable" and would be a differentiator even against the MPC.

## Things not worth building against this MCP

- Choke groups/choke parameters — absent.
- Swing — absent.
- Macros — absent.
- Song-level automation — not exposed; pattern modulation is.
- Clip conversion/content editing — limited; units own that.
- Live USB audio class capture — the gadget is network + MIDI, and the optional Tap VST is a
  lab experiment; the sane path is still the offline bounce.
