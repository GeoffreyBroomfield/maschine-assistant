# Architecture

## Process model

One Electron window, no framework, no build step for the UI.

```
main.js ── IPC ── preload.js ── contextBridge ── index.html (renderer)
   │                                                    │
   │ fetch (streamable HTTP)                            │ canvas / DOM / WebAudio / WebMIDI
   ▼                                                    ▼
Maschine+ MCP  http://192.168.99.1:3019/mcp        Maschine+ USB MIDI "MASCHINE Plus"
(and fallback http://maschine-plus.local:3019/mcp)
```

- **`main.js`** — MCP client (Node `fetch`), session id, IPC, SSH upload, file dialogs,
  favourites storage, WebMIDI permission handler, screenshot mode, window sizing.
- **`preload.js`** — `contextBridge.exposeInMainWorld('maschine', {...})`. No Node in the page.
- **`index.html`** — everything else: markup, CSS variables, JS, two canvases (piano roll +
  velocity), the Kit grid, the Arranger, the Synth knobs and the Tools table.
- **`server.py`** — optional stdlib HTTP fallback for a browser: same page, `/api/health`,
  `/api/tools`, `/api/call`, `/chords.json`. No local-disk listing, no SSH upload, no dialogs.
- **`chords.json`** — precomputed chord voicings from the user's `@Chord Toolkit` (24 keys × 19
  qualities × 4 voicings; `m79` aliased to `m9`).
- **`skin/recolor.py`** — separate tool for the device skin (see `SKIN.md`).

## Connection logic (main.js)

```
MCP_USB  = http://192.168.99.1:3019/mcp      (default)
MCP_WIFI = http://maschine-plus.local:3019/mcp (fallback)
MCP_PINNED = --mcp=<url> or MASCHINE_MCP
MCP_MANUAL = true after mcp:setUrl (header selector)
```

- `post(payload)` sends JSON-RPC, captures `Mcp-Session-Id` on every response, parses JSON or
  the first SSE `data:` line, 60 s timeout via `AbortController`.
- `ensureInit()` / `callRaw(tool, args)`: one retry after resetting the session; returns
  `structuredContent` when present, else parses `content[0].text`; `isError` becomes a thrown
  Error.
- `mcp:health`: if not pinned/manual, probe **USB then Wi-Fi** with 4 s timeout each; the first
  that answers `get_app_info` wins and becomes `MCP_URL`. If the USB cable is unplugged the
  next Recheck lands on Wi-Fi; when it's back, USB wins again. A failed probe restores the old
  URL/session.
- `--mcp`/env or a manual selector pick pins one endpoint for the session.
- **Never parallelise** MCP calls — the server closes the socket on concurrent requests.

## IPC surface

| channel | direction | what |
|---|---|---|
| `mcp:call` | invoke | `(tool, args)` → JSON-RPC `tools/call` result |
| `mcp:health` | invoke | probe + `get_app_info`; `{ok, url, app|error}` |
| `mcp:tools` | invoke | `tools/list` for the Tools tab |
| `mcp:setUrl` | invoke | pin an endpoint, clear session |
| `chords` | handle | load `chords.json` |
| `kit:save` / `kit:open` / `kit:pickAudio` / `kit:readAudio` | invoke | dialogs + audio as base64 |
| `kit:saveLibrary` / `kit:listLibrary` / `kit:readLibrary` | invoke | `~/Documents/Maschine Assistant/kits/*.kit` |
| `fs:list` | invoke | `{path, parent, items:[{name, path, dir, size}]}`; audio extensions filter, hidden skipped |
| `fav:get` / `fav:set` | invoke | favourites JSON in `app.getPath('userData')/favorites.json`; defaults Home, FL Samples (`~/Documents/Image-Line/Samples`), Downloads, Desktop |
| `unit:upload` | invoke | atomic SSH upload: `cat > .<name>.part-*` → `mv` → best-effort chown; the old final file is untouched until the rename |
| `stems:prepare` | invoke | make `~/Documents/Maschine Assistant/Stems/<project> <timestamp>/`, return the path |
| `unit:ensureDir` / `unit:removeDir` | invoke | SSH `mkdir -p … && chmod 777` / `rm -rf` for the hidden remote stem directory |
| `stems:fetch` | invoke | download each rendered WAV over SSH, trim the tail bar at the arrangement length, scan for clipping, rename |
| `snapshots:create` | invoke | download the current `.mxprj`, scan it plus `get_sampler` paths for samples, download them, write `manifest.json` |
| `snapshots:list` | invoke | list local `Documents/Maschine Assistant/Snapshots` entries with manifests |
| `snapshots:restore` | invoke | upload the snapshot samples then the project file to their original remote paths (atomic helper) |
| `sample:fetch` | invoke | download the focused Sampler sample from the card over SSH to the app's sample cache; returns WAV format/frame count |
| `tags:scan` | invoke | run `tools/drum_tags.py plan` over SSH; summary + unmatched review list, no DB writes |
| `tags:apply` | invoke | stop Maschine, back up `/ni/db3-database`, write the expected tag plan, restart Maschine |
| `tags:saveReview` | invoke | save the unmatched-samples CSV via a save dialog |
| `shell:openPath` | invoke | reveal an output folder from the Stems or Project tab |

Permissions: `session.setPermissionRequestHandler` grants `midi` (and media) to the page so
WebMIDI audition works in Electron.

## Renderer state and flow

Globals (classic script, hoisted helpers):

- `R` — piano roll: notes, view, drag, selection, undo/redo stack (200), scale, chord blocks,
  auto-fit zoom. Canvas constants `PPQ=960`, `KEY_W=62`, `RULER_H=26`.
- `KIT` — 16 pads `{name, path, buffer, volume, pan, tune, poly, choke, env, att, hold, dec,
  sus, rel, mute}`, plus WebAudio voices/decoding.
- `AR` — arranger: groups, patterns per group, scenes, sections, selection, view, transport
  cache, follow timer/rAF; `stemModes` (group_id → `group`/`sounds`, persisted in
  `localStorage`), `bouncing`, `stemOut`.
- `P` — project backup: current project summary, local snapshots, selection, auto-snapshot flag.
- `Y` — synth: current parameter page, modulation result/range, perform settings.
- `LB` — local browser (`listLocal`); `MB` — unit browser (`mProducts`, `mOpenProduct`,
  `mOpenBank`, `mOpenSub`, `browserSet` polls busy/scanning); `FAVS`.
- `Y` — synth parameter page; `TOOLS` — tools list.
- `TG` — tags plan, busy flag; `tagsScan`/`tagsApply`/`tagsExport` + the Tags tab.
- `SMP` — Sample editor: the decoded AudioBuffer, slice markers, cursor/playhead, zoom and the local AudioContext.

Rendering is direct DOM (`renderKit`, `arrRender*`, `renderMB`, `renderLocal`, …) plus two
2D canvases (`drawRoll`, velocity lane). Icons are inline SVG paths in `_ICONS`, injected
once into every `[data-ico]` element.

Layout:

- `resizeCanvases()` — canvas pixel size + roll auto-fit; also calls `layoutKitStage()`.
- `layoutKitStage()` — square pad grid = `min(stage w, stage h) − 2`; a `ResizeObserver` on
  `.kitstage` plus the window `resize` handler keep it true on maximise.
- Arranger: timeline is horizontally scrollable, blocks are absolutely positioned by
  `position_ticks / bar × 64px`; drag handlers mutate only on drop (MCP is the store).

Tab switch: `nav button[data-tab]` → show `#<tab>`; roll → resize, synth → read, kit → layout,
arranger → `arrLoad()`; leaving the Arranger stops follow.

### Follow (Arranger)

`arrPoll()` single-flight: `get_transport` (~25 ms with the 20 ms unit tick), stamp
`AR.tpAt`, then `setTimeout` for the remainder of 50 ms. Between samples a `requestAnimationFrame`
loop computes `playhead + elapsed × tpb × tempo / 60`; if `loop_active` it wraps inside
`loop_begin … loop_begin + loop_length`. Stops on uncheck, tab leave, or when the transport is
not playing.

### Bounce Stems

`arrBounceStems()` reads sections, scenes, patterns and events over MCP, creates a temporary
("Stems Temp") scene and one song-length pattern per group, copies each section's pattern
events into place (looping/truncating to the section length), then calls `export_audio` per
group or per sounding sound. Main (`stems:fetch`) downloads the WAVs over SSH, trims the WAV
at the arrangement length (the unit adds a loop tail), scans for full-scale samples and
renames the files to `Group.wav` / `Group - Sound.wav`. The temporary patterns and scene are
deleted in a `finally`, and the original view/section/group/sound focus is restored. It
refuses while the song clips layer is on. See `docs/STEMS.md`.

### Kit → Send to Maschine

`kitSendToMaschine()`:
1. `get_app_info` reachability; host = selected MCP host.
2. upload each filled pad's local file over SSH to
   `User Content/<safe kit name>/<safe sample name>.<ext>` (dedup by filename), then
   `rescan_library`.
3. `create_group` → `set_group_name`.
4. per pad: `load_into_sound`, `set_sound_routing` (level/pan), `set_sound_properties` (name),
   `set_parameter` polyphony (page 0), tune/type/envelope (page 1, by name + display).
5. `save_group {path: "…/Maschine 2/Groups/<name>.mxgrp", overwrite:true}`; `rescan_library`.
Serial. Failures accumulate into the status line; choke groups are noted as unsupported.

### Project snapshots

`projSnapshotNow()` first saves unsaved changes to the project's current file (a saved `.mxprj`
is required), asks `get_sampler` for sample paths on every equipped sound, then main's
`snapshots:create` downloads the `.mxprj`, scans it for absolute audio paths, merges in the
sampled paths, downloads the samples and writes a manifest. `restoreSnapshot` uploads samples
first (atomic temp+rename), then the project file; the renderer calls `load_project` with
`discard_changes` after a confirmation. Auto-snapshot is a localStorage-backed checkbox and runs
before `arrBounceStems` and `kitSendToMaschine`; it aborts the risky action if the snapshot is
incomplete. See `docs/PROJECT.md`.

### Modulation, parameter snapshots and telemetry

`readSynth` now passes each parameter's own sparse `index` when writing, not the array position.
`readMod` / `modAdd` / `modClear` operate on the focused pattern's modulation; the lane is an
inline SVG. `readPerform` / `store_parameter_snapshot` / `recall_parameter_snapshot` /
`delete_parameter_snapshot` and `set_perform_settings` back the parameter-snapshot controls.
`telemetryTick()` polls `get_performance` and `get_master_routing` at 1 Hz for the footer and
skips while disconnected, hidden or busy. See `docs/SYNTH.md`.

## Build & flags

```
env -u ELECTRON_RUN_AS_NODE npx electron . [--mcp=…] [--demo] [--width=…] [--height=…] [--screenshot=…]
CSC_IDENTITY_AUTO_DISCOVERY=false env -u ELECTRON_RUN_AS_NODE npx electron-builder --mac dir
codesign --force --deep --sign - "dist/mac-arm64/Maschine Assistant.app"
```

`ELECTRON_RUN_AS_NODE=1` inherited from some shells makes Electron run as plain Node;
unset it. `--screenshot=<png>` loads the page, waits, captures and quits (used for layout
checks at 16:9 / 16:10 / 21:9).

## Testing what was built

- `--screenshot` at several window sizes; Chrome headless with `file://…?tab=kit` for static
  layout.
- Live parity: Python/Node JSON-RPC helper against `/mcp` (initialize + tools/call) and — for UI
  flows — launching Electron with `--remote-debugging-port=9222` and evaluating page functions
  over CDP (`arrLoad()`, synthetic `DragEvent`s to test the arranger drag handlers, etc.).
- Every destructive test was done in a scratch group/scene/section and then removed, with focus
  and view restored.
