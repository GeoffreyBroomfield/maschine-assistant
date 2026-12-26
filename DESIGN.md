# Design notes

Living document. Current state 2026-12-26 (unit on, USB preferred).

## What it is

A standalone Electron companion for the Maschine+ over the unit's MCP server. Goal: remove the
rotary/tag maze — find samples, build kits and patterns, arrange scenes, all from the Mac with
USB sends back to the unit. Five tabs:

| tab | job |
|---|---|
| Arranger | Maschine Timeline: scenes (pattern per group) → sections on a draggable bar-scaled timeline; **follow** the transport |
| Kit | sample browser (This Mac / Maschine+), 4×4 pad grid, per-pad sampler settings, `.kit` recipes, **Send to Maschine** |
| Piano Roll | FL-style note editing with scale lock, chord palette (linked blocks), commit → new pattern |
| Synth | focused sound's plug-in parameter page; sliders write `set_parameters`; follow |
| Tools | all 117 MCP tools + raw call box |

Deferred / not in the app: clip editing (per-group song layer), USB audio (doesn't exist on
this unit), Co-Producer/Arcade integration (see below).

## Architecture

See `docs/ARCHITECTURE.md`. Summary: main.js = MCP client (sequential fetch, session id) + IPC
(dialogs, dir listing, favourites, kit library, SSH upload/download, WAV stem trimming) +
USB-first health with Wi-Fi
fallback. preload = `window.maschine`. index.html = all UI with globals `R` (roll), `KIT`,
`AR` (arranger), `LB`/`MB` (browsers), `Y` (synth).

## Decisions (keep unless contradicted)

- Standalone Electron, no framework, no UI build step; single index.html.
- Chords from the user's own `@Chord Toolkit`; chord blocks are linked (move/resize/delete as
  one; `Ctrl+Shift+U` unlinks).
- Commit is non-destructive: writes a **new pattern** (`create_pattern` → `add_notes` with
  `position_ticks`/`length_ticks` → `set_pattern` name).
- Kit pads model the device (volume, pan, tune, polyphony, envelope); send maps volume/pan to
  `set_sound_routing`, envelope/tune/polyphony to Sampler page 1/0 by name+display. Choke is UI
  only (not in MCP).
- Local kit library at `~/Documents/Maschine Assistant/kits/*.kit`; browser fallback uses
  download/upload.
- Endpoint: **USB default** (`192.168.99.1`), fallback Wi-Fi (`maschine-plus.local`); manual
  selector pins per session.
- App theme = original grey/amber (`#111214` bg, `#d98a3a` accent); the **Maschine skin is made
  to match the app**, not the reverse (see `docs/SKIN.md`).
- Arranger: sections (whole-scene blocks) are the editable layer; clips listed-only. Drag =
  reorder/insert; edge drag = length; follow is visual-only.
- Updates are manual rebuilds; ad-hoc signing (no Developer ID yet).
- **Bounce Stems** is offline and section-only: flatten the section arrangement into a
  temporary song-length pattern per group, call `export_audio` per group or per sounding
  Sound, download over SSH, trim the export tail at the arrangement length. Per-group choice:
  Group stem (post group FX) or Per sound (pre-group FX). Refuses while the song clips layer is
  on; recommends WAV 48 kHz 32-bit float with Normalize and Loop Optimize off. See
  `docs/STEMS.md`.

## Open questions

- **Piano Roll**: live playhead (same follow as Arranger); individual note delete via
  `get_events`/`set_events`/`delete_events`? Currently whole-pattern commit.
- **Kit**: sample audition into device prehear; explicit target sound; Send-to-Maschine progress
  UI; kits containing many pads / same sample dedup.
- **Arranger**: clip layer UI (positions/resize via MCP only; convert-to-clips must be done on
  the unit); scene matrix drag to assign patterns; playhead on the Piano Roll. Bounce Stems
  cannot see clip/song-layer material, parameter automation or note probability; a cancel
  button and a preflight showing the unit's current audio-export settings would help.
- **Synth**: follow the unit's focused page (is it exposed?), presets browser, multiple slots.
- **Co-Producer/Arcade**: cannot run on Maschine+ (no Linux builds). Possible Mac-side drop:
  accept a dragged sample from the plugin in the Kit tab (file-promise/raw-audio drops) or a
  watched bounce folder as a favourite.
- **iLok**: License Manager 5.3.2 crashes on macOS 27.2.1; installer 6.0.3 downloaded
  (needs admin password). Blocking the optional tiny AU-host idea.
- Packaging: real signing/notarisation. Windows build exists (unpacked, Noctis); Linux untested.
- Settings UI for MCP endpoint / favourites (today flag, env, selector, files in userData).
