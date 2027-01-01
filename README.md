# Maschine Assistant

A desktop companion for the Native Instruments **Maschine+**.

The Maschine+ is a standalone groovebox — two small displays, a row of knobs, a 4×4 pad grid —
running a Linux build of Maschine that also serves an **MCP server** on its USB network (port
3019). This app drives that server from macOS or Windows and does the things the box's own UI
makes slow: browsing the whole sample library, auditioning loops, building a 16-pad kit, drawing
notes in a piano roll, arranging scenes on a timeline, editing plug-in parameter pages — and
pushing the result back to the unit with one click of **Send to Maschine** over the USB cable.

Electron for macOS and Windows. Releases carry `Maschine-Assistant-<version>-arm64.dmg` (macOS,
ad-hoc signed) and `Maschine-Assistant-Setup-<version>.exe` (Windows, per-user NSIS installer);
the [Releases](../../releases) page has the downloads.

![Kit workspace: the Maschine+ sample browser, 16-pad grid and pad settings](app-theme.png)

## How it works

Two channels reach the unit:

- **MCP over HTTP** — `http://<unit>:3019/mcp` (`192.168.99.1` USB ECM on macOS, `192.168.199.1`
  USB RNDIS on Windows, `maschine-plus.local` over Wi-Fi). Every read and edit — project, groups,
  sounds, patterns, notes, plug-in parameters, transport — is a tool call on that server. The
  unit refuses concurrent requests, so `main.js` serialises every call through one queue.
- **SSH** — sample uploads, stem bounces, project snapshots and the drum-library tags move files
  with `ssh`/`scp`, after a one-time `ssh-copy-id root@<unit>`.

There is no account and no cloud service: everything this app sends goes to the unit over the USB
or Wi-Fi link. (The Co-Producer plug-in itself is a separate application and talks to Output's
service on its own; the bridge around it does not.)

`main.js` is the Electron main process: MCP client, queue, IPC, SSH helpers, file dialogs, the
window, and the `--screenshot` mode. `preload.js` exposes a small `window.maschine` API through
`contextBridge`; `index.html` is the whole interface — no framework, no build step. `server.py` is
a stdlib browser fallback for development. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) has the
process model and the full IPC surface.

The **Co-Producer** page is an optional tool module. Its editor is hosted by a separate small
application, [coproducer-bridge](https://github.com/GeoffreyBroomfield/coproducer-bridge), which
also carries the plugin host and the host tempo. Everything else — every other tab, the drop
zone's upload path, Send to Maschine — is in this repository.

## Workspaces

The sidebar groups every page into five workspaces:

- **Song** — Arranger, Piano Roll
- **Sound** — Kit, Sample, Synth, Editor, Chain
- **Library** — Loops, Library
- **Tools** — manifest-driven tool modules from `tools/modules.json` (Co-Producer)
- **System** — Project, System, Tags, MCP Console

**Ctrl/Cmd+K** opens the command palette. **Alt+1–5** jumps to a workspace's last page, and **Ctrl/Cmd+PageUp/PageDown** cycles pages. The last page is restored on launch. The connection/status controls live in the header and telemetry stays in the footer across every workspace.

The native application menu mirrors the app: **File** (Reconnect), **Edit**, **View** (Jump to Page, zoom, full screen), **Go** (every page, every tool module and the debug console), **Window**, and **Help** (keyboard shortcuts). On macOS the app menu carries the standard About/Hide/Quit roles.

The interface follows Maschine's flat dark surface language: orange accent, compact controls, segmented level buttons and visible steppers for slot/page. The **debug** checkbox in the sidebar reveals raw MCP responses and the **Tools** console. It's off by default; normal pages show human-readable summaries instead of JSON.

## Tabs

| Tab | What it does |
|---|---|
| **Arranger** | Maschine Timeline: scenes (one pattern per group) on the left, sections and the per-group **Song clips** strip on the right. Drag scenes onto the timeline, drag sections to reorder, drag a section edge to resize; create, move, trim, duplicate, double and delete song clips. **Follow** polls `get_transport` at ~20 Hz and interpolates the playhead between polls. A **Stems** panel on the right bounces each group as one stem or as one per playing Sound, for the whole section arrangement — see [docs/STEMS.md](docs/STEMS.md). |
| **Kit** | Three columns — sample browser (This Mac / Maschine+), a 4×4 pad grid, pad settings. Drag audio onto a pad **or anywhere on the Kit tab**; file-promise/raw-audio drops (Co-Producer and similar) are staged in `Documents/Maschine Assistant/Co-Producer`. Audition with WebAudio, save/load `.kit` recipes, and **Send to Maschine**: uploads samples over SSH, rescans, creates the group, loads each pad, applies level/pan/tune/polyphony/envelope, saves the `.mxgrp`. |
| **Sample** | Focused Sampler waveform from the card, bar ruler and click, local non-destructive slice markers, **16 slices**, **Detect slices**, QWERTY slice audition, Rubber Band **Warp** with elastic presets and **Quantize** to grid, a selectable **Cut** mode (split, trim first/second half, warp to double BPM), and **Push to group** with Mono (Voice 1 / Choke 1) into the selected Group. Drop a local audio file on this tab to upload and load it into the focused sound. See [docs/SAMPLE.md](docs/SAMPLE.md). |
| **Piano Roll** | FL-style canvas roll for the focused group/pattern: draw, move, resize, marquee, undo/redo, velocity lane, scale lock, chord stamp + draggable palette (linked chord blocks). **Commit → new pattern**. The **Pattern events** panel edits probability/mute, CC, pitch bend, channel pressure and poly pressure on the focused pattern; **Note settings** exposes step grid, keyboard mode, root/base key and probability lock; **Export MIDI** writes a local `.mid`. |
| **Synth** | Reads the focused sound's plug-in parameter pages (`get_parameters`) and writes knobs with `set_parameters`; segmented **Sound / Group / Master** level buttons and slot/page steppers; pattern **modulation** lane plus project **parameter snapshots** and perform/morph settings. Optional follow. |
| **Editor** | Dedicated page-based plug-in editor: finds the focused sound's Snarl instance (falls back to the first plug-in slot), reads every parameter page, labels Snarl's pages Oscillator / Envelope & LFO / Preset & FX / Warp / Sub / Noise, and writes controls by stable `slot_id`. Follow polls the active editor. Generic plug-ins still render their pages. |
| **Chain** | Sound, Group or Master plug-in chain: read slots, move, replace, add internal Maschine modules and installed VST/VST3 plug-ins, remove, and jump straight to a slot's parameters in Synth. |
| **Co-Producer** | Tool module in the **Tools** workspace, Windows and macOS. Hosts Output Co-Producer VST3 (`Co-Producer Bridge --embed`; a child window on Windows, a borderless floating window over the page on macOS) and shows a shared drop zone that uploads audio to the focused Maschine+ Sound. A **Tempo** button feeds the Maschine+ project tempo (`get_project`) to the plug-in as its host tempo (VST3 process context), and the page sends it once automatically when the tool opens. On macOS the bridge is bundled from `../coproducer-bridge/build/CoProducerBridge_artefacts/Release/Co-Producer Bridge.app`. Modules and the helper contract are documented in [docs/TOOLS.md](docs/TOOLS.md). |
| **Loops** | Local loop library over chosen folders (Co-Producer drops, detected Splice folders, favourites, added folders): recursive audio scan with WAV duration, BPM/key/type heuristic, search/filter, heuristic **Suggest** ranking, WebAudio audition, drag to a Kit pad, or upload and load into the focused sound. No cloud account or Splice/Co-Producer API is used. |
| **Library** | NI products and install/update/uninstall tasks, Custom VSTs (list/rescan/enable), group clipboard/colour/import/delete, `.mxsnd` save, content paths with per-path rescan, library location issues and the browser preview-file probe. |
| **System** | Audio and system settings (sample rate, buffer, Ableton Link, output mirroring, airplane mode), MIDI inputs/outputs, audio threads and the performance recorder. **Stop & save CSVs** writes the five recorder CSVs into `Documents/Maschine Assistant/Profiles`. |
| **Project** | Copies the open `.mxprj` and every referenced sample to `Documents/Maschine Assistant/Snapshots`, lists and restores them, and can auto-snapshot before Send/Bounce. **Save now / Save as / Save with samples / New project** cover project files and hybrid `new_project` starts. See [docs/PROJECT.md](docs/PROJECT.md). |
| **Tags** | Conservative drum-library tagging over SSH: scans `User Content/drums`, proposes only clear folder/filename tags, exports the unmatched review list, and writes to the library DB after backing it up and restarting Maschine. See [docs/TAGS.md](docs/TAGS.md). |
| **MCP Console** | Every MCP tool with its input schema and a raw JSON call box. The escape hatch; visible only when **debug** is on. |

## Screenshots

Kit is the image at the top. The rest, from the current build:

Piano Roll with the built-in demo pattern (the **Demo** button loads it without touching the unit):

![Piano Roll with the demo pattern](roll-demo.png)

Tools → Co-Producer: Output's plug-in editor hosted inside the Assistant, with the Maschine+
project tempo handed to it as host tempo:

![Co-Producer tool module](docs/coproducer.png)

Local loop library and the Library page (NI products, custom VSTs, content paths):

![Local loop library](docs/loops.png)

![Library](docs/library.png)

Conservative drum-library tagging:

![Drum tags](docs/tags-tab.png)

The footer of every tab shows engine state, CPU load, audio-overload count and the master peak
meter from `get_performance` / `get_master_routing`.

## Connection

- **USB is preferred.** The unit exposes two network gadgets: macOS sees ECM on
  `192.168.99.1` (`usb1`); Windows sees RNDIS on `192.168.199.1` (`Ethernet 2`). The app
  defaults to the platform's USB address and probes **both USB endpoints before Wi-Fi**.
  Measured ~340 Mbit/s, ~0.8 ms ping, 0.06 ms jitter.
- **Wi-Fi fallback:** `http://maschine-plus.local:3019/mcp`. The unit's radio is 2.4 GHz
  802.11n (150 Mbit/s PHY); measured 29–51 Mbit/s and 9–16 ms ping. The app falls back
  automatically on every Recheck; USB wins again when it's back. If `.local` resolution is
  unavailable, pin the unit's Wi-Fi address with `--mcp=<url>`.
- `--mcp=<url>` / `MASCHINE_MCP` pins an endpoint. Picking one in the header dropdown pins it
  for the session.
- The server has **no auth** — keep it on a trusted network / turn it off when done.
- **Send to Maschine**, **Bounce Stems**, and **Project snapshots** also need key auth on the unit:
  `ssh-copy-id root@<unit>` (they upload/download over SSH; MCP is the control channel).

## Install / run

### Releases

Download the installer for the platform from [Releases](../../releases) and install:

- **macOS** — open the `.dmg` and drag **Maschine Assistant** onto Applications. The build is
  ad-hoc signed and not notarized, so Gatekeeper will say it cannot verify the developer: use
  right-click → Open the first time, or `xattr -dr com.apple.quarantine "/Applications/Maschine Assistant.app"`.
- **Windows** — run `Maschine-Assistant-Setup-<version>.exe` (installs per-user, no admin). The
  installer is not code-signed, so SmartScreen may say "Windows protected your PC": More info →
  Run anyway.

Requires **Rubber Band 4** for the Sample tab's Warp. The Windows build bundles the GPL Rubber Band 4 command-line executable in `tools/rubberband` and copies it to `resources/rubberband`; on macOS install it with `brew install rubberband`. Set `RUBBERBAND` to override the executable path.

```sh
open "$HOME/Applications/Maschine Assistant.app"     # installed copy
# The app holds a single-instance lock; launching it again focuses the existing window.
# If the installed app.asar is newer than the running process, that second launch relaunches
# into the new build instead of leaving a stale window in front.

# from source
npm install
env -u ELECTRON_RUN_AS_NODE npx electron .            # Electron sets ELECTRON_RUN_AS_NODE in some shells
env -u ELECTRON_RUN_AS_NODE npx electron . --demo --screenshot=/tmp/shot.png
```

Flags: `--mcp=<url>`, `--demo`, `--tab=<tab>`, `--width=`, `--height=`, `--screenshot=<png>`, `--shot-delay=<ms>`.
Environment: `MASCHINE_MCP=<url>`.

Browser dev fallback (no Electron, no local-disk or drag features):

```sh
python3 server.py                 # http://127.0.0.1:8791
python3 server.py --mcp http://192.168.99.1:3019/mcp
```

### Build

The Co-Producer tool module needs the bridge built first, in the sibling `../coproducer-bridge`
checkout ([GeoffreyBroomfield/coproducer-bridge](https://github.com/GeoffreyBroomfield/coproducer-bridge)),
which is what the `extraResources` entries below copy from. Its README has the per-platform
build commands.

Local install on macOS (unpacked dir, ad-hoc signed):

```sh
CSC_IDENTITY_AUTO_DISCOVERY=false env -u ELECTRON_RUN_AS_NODE npx electron-builder --mac dir
codesign --force --deep --sign - "dist/mac-arm64/Maschine Assistant.app"
ditto "dist/mac-arm64/Maschine Assistant.app" "$HOME/Applications/Maschine Assistant.app"
```

Codesign auto-discovery fails here (two Apple Development identities share a name); ad-hoc
signing is enough for local use, so macOS may re-ask on first launch after a rebuild.

Release artifacts:

```sh
npm run dist:dmg    # macOS dmg (arm64)            -> dist/Maschine-Assistant-<version>-arm64.dmg
npm run dist:exe    # Windows NSIS installer (run it on Windows) -> dist/Maschine-Assistant-Setup-<version>.exe
```

The Windows installer is built on the Windows machine: electron-builder's NSIS target needs
wine to build off-platform. Attach both files to the GitHub release for the tag.

## Repo layout

```
main.js        Electron main — MCP client (fetch), IPC, SSH upload/download, WAV stem trimming, file dialogs, WebMIDI permission
preload.js     contextBridge: window.maschine { call, health, tools, setUrl, listDir, favorites, uploadSample, ... }
index.html     the whole UI (no framework): canvas piano roll, kit grid, arranger, synth panel, tools
chords.json    24 keys × 19 qualities × 4 voicings from the user's @Chord Toolkit (m79 = m9 alias)
server.py      browser dev fallback
skin/          recolor.py for the Maschine+ Custom Resources skin (+ docs/SKIN.md)
docs/          ARCHITECTURE, MCP, ARRANGER, SKIN, STEMS, PROJECT, SYNTH
lab/tap/       pass-through VST3 audio tap over the USB Ethernet link (see lab/tap/README.md)
tools/         drum_tags.py — conservative tag planner/applier run on the Maschine+ over SSH
```

The Co-Producer bridge is a separate repository:
[GeoffreyBroomfield/coproducer-bridge](https://github.com/GeoffreyBroomfield/coproducer-bridge)
(JUCE 8.0.15, AGPLv3). Clone it beside this one as `../coproducer-bridge` to build the module.

## Safety

- The app edits the **open project** on the unit. Most edits are undo steps on the device, but
  save your project before big runs (arranger builds, kit sends).
- `Send to Maschine` writes to `User Content/<Kit>/` and `Maschine 2/Groups/<Kit>.mxgrp` on the
  SD card, then creates a group in the open project — check the name before sending.
- Dropping into Kit or the Sample tab, or **Load into focused sound** in Loops, uploads to
  `User Content/Maschine Assistant Drops/` (or `User Content/<Kit>/` for Send). The focused
  sound's sample is replaced; the open project is saved first if it already has a file.
- Manual changes made on the unit are picked up by Refresh / Recheck; the app holds no hidden
  state beyond its local kits, favourites, snapshots and stems.
- **Project** snapshots copy the `.mxprj` and its samples to local storage; restoring writes them
  back to the original paths and calls `load_project`, so unsaved changes in the open project are
  discarded after confirmation. The optional auto-snapshot runs before Send/Bounce and stops the
  action if the snapshot is incomplete. See [docs/PROJECT.md](docs/PROJECT.md).
- Sample uploads stage to a temporary name and rename into place, so a dropped SSH connection
  does not replace the real sample with a half file.
- **Sample** splits are written to the unit immediately and **Apply** creates a new Group; the app has no Undo button for them — use **Shift + Pad 1** on the unit. Save the open project first. See [docs/SAMPLE.md](docs/SAMPLE.md).
- **Tags → Apply** stops and restarts Maschine and edits the library database. It takes a
  backup of `/ni/db3-database` first and aborts if the scan count changed; save an open project
  before applying. The pass only writes the clear folder/filename tags and lists the rest.

## Known limits

- Choke groups, swing and macros are not exposed by this MCP version. The Kit Maker's choke
  field is UI-only; the Synth tab exposes modulation and parameter snapshots instead.
- Project snapshots are backup/restore, not project diff or merge; the `.mxprj` is binary. They
  need a saved project file on the unit, and auto-snapshot refuses to proceed if the snapshot is
  incomplete.
- Clips (the per-group song layer) can be created, moved, trimmed, duplicated, doubled and
  deleted from the app; clip **contents** are still edited on the unit in Clip view. MCP has no
  convert-to-clip call.
- `export_midi` and performance CSV profiles need SSH key auth on the unit. The local destination
  is chosen by a save dialog (MIDI) or written under `Documents/Maschine Assistant/Profiles`
  (performance CSVs). `audio_load.csv` is empty on non-beta builds, as the recorder reports
  `records_audio_load: false`.
- Loop metadata (BPM/key/type) is heuristic, parsed from filenames/paths and WAV headers; it
  never reads audio content. Scans are recursive with a 20,000-file cap. Splice and Co-Producer
  are folder-based only — there is no account login, cloud API or plugin host in the assistant.
- Bounce Stems follows the **section** arrangement (notes and MIDI in patterns), not the song
  clips layer; it refuses while the clips layer is on. Use the unit's File → Export Audio for clips.
- No USB audio: the gadget exposes network + MIDI only. Samples get in by file (Send / drag) or
  line-in.
- Real-time follow is visual only: MCP has ~20 ms control tick and is strictly sequential.
- Windows: `npm run dist:win` produces `dist/win-unpacked`, `npm run dist:exe` the NSIS
  installer; both are built on Windows. Linux untested.
- Hardware screen/dialog MCP tools (`get_hardware_screenshot`, `get_open_dialog`,
  `press_dialog_button`) are still only reachable through the Tools tab.
- No in-app settings dialog yet; endpoint via flag/env/selector and favourites in userData.
