# Maschine Assistant

A desktop companion for Native Instruments **Maschine+**. It talks to the unit's MCP server
(`http://<unit>:3019/mcp`) and gives you the things the box's own UI makes slow: browsing the
whole sample library, building kits and patterns without the rotary maze, and arranging scenes on
a draggable timeline — with a one-click **Send to Maschine** back over USB.

Electron (macOS; plus a Windows build target), ad-hoc signed, installed as `~/Applications/Maschine Assistant.app` — and on Noctis as `dist/win-unpacked/Maschine Assistant.exe` with Desktop and Start Menu shortcuts.

![Kit workspace](app-theme.png)

## Tabs

| Tab | What it does |
|---|---|
| **Arranger** | Maschine Timeline: scenes (one pattern per group) on the left, sections on the right. Drag scenes onto the timeline, drag sections to reorder, drag a section edge to resize. **Follow** polls `get_transport` at ~20 Hz and interpolates the playhead between polls. A **Stems** panel on the right bounces each group as one stem or as one per playing Sound, for the whole section arrangement — see [docs/STEMS.md](docs/STEMS.md). |
| **Kit** | Three columns — sample browser (This Mac / Maschine+), a 4×4 pad grid, pad settings. Drag audio onto pads, audition with WebAudio, save/load `.kit` recipes, and **Send to Maschine**: uploads samples over SSH, rescans, creates the group, loads each pad, applies level/pan/tune/polyphony/envelope, saves the `.mxgrp`. |
| **Sample** | Focused Sampler waveform from the card, bar ruler and click, local non-destructive slice markers, **16 slices**, **Detect slices**, QWERTY slice audition, Rubber Band **Warp** with elastic presets and **Quantize** to grid, and **Push to group** with Mono (Voice 1 / Choke 1) into the selected Group. See [docs/SAMPLE.md](docs/SAMPLE.md). |
| **Piano Roll** | FL-style canvas roll for the focused group/pattern: draw, move, resize, marquee, undo/redo, velocity lane, scale lock, chord stamp + draggable palette (linked chord blocks). **Commit → new pattern**. |
| **Synth** | Reads the focused sound's plug-in parameter pages (`get_parameters`) and writes knobs with `set_parameters`; pattern **modulation** lane plus project **parameter snapshots** and perform/morph settings. Optional follow. |
| **Project** | Copies the open `.mxprj` and every referenced sample to `Documents/Maschine Assistant/Snapshots`, lists and restores them, and can auto-snapshot before Send/Bounce. See [docs/PROJECT.md](docs/PROJECT.md). |
| **Tags** | Conservative drum-library tagging over SSH: scans `User Content/drums`, proposes only clear folder/filename tags, exports the unmatched review list, and writes to the library DB after backing it up and restarting Maschine. See [docs/TAGS.md](docs/TAGS.md). |
| **Tools** | Every MCP tool with its input schema and a raw JSON call box. The escape hatch. |

![Arranger](arranger-demo.png)
![Stems panel](docs/stems-panel.png)
![Project snapshots](docs/project-tab.png)
![Synth modulation](docs/synth-mod.png)
![Piano Roll](roll-demo.png)
![Sample editor](docs/sample-tab.png)
![Drum tags](docs/tags-tab.png)

The footer of every tab shows engine state, CPU load, audio-overload count and the master peak
meter from `get_performance` / `get_master_routing`.

## Connection

- **USB is preferred.** The unit exposes a network gadget on `192.168.99.1` (`usb1`); the app
  defaults to `http://192.168.99.1:3019/mcp`. Measured ~340 Mbit/s, ~0.8 ms ping, 0.06 ms jitter.
- **Wi-Fi fallback:** `http://maschine-plus.local:3019/mcp`. The unit's radio is 2.4 GHz
  802.11n (150 Mbit/s PHY); measured 29–51 Mbit/s and 9–16 ms ping. The app falls back
  automatically on every Recheck; USB wins again when it's back.
- Windows has no mDNS for the `.local` name, so the probe also tries the Wi-Fi IP (`192.168.1.102`) after the name; Noctis reaches the unit that way.
- `--mcp=<url>` / `MASCHINE_MCP` pins an endpoint. Picking one in the header dropdown pins it
  for the session.
- The server has **no auth** — keep it on a trusted network / turn it off when done.
- **Send to Maschine**, **Bounce Stems**, and **Project snapshots** also need key auth on the unit:
  `ssh-copy-id root@<unit>` (they upload/download over SSH; MCP is the control channel).

## Install / run

Requires **Rubber Band 4** for the Sample tab’s Warp: `brew install rubberband`.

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

```sh
CSC_IDENTITY_AUTO_DISCOVERY=false env -u ELECTRON_RUN_AS_NODE npx electron-builder --mac dir
codesign --force --deep --sign - "dist/mac-arm64/Maschine Assistant.app"
ditto "dist/mac-arm64/Maschine Assistant.app" "$HOME/Applications/Maschine Assistant.app"
```

Codesign auto-discovery fails here (two Apple Development identities share a name); ad-hoc
signing is enough for local use, so macOS may re-ask on first launch after a rebuild.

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

## Safety

- The app edits the **open project** on the unit. Most edits are undo steps on the device, but
  save your project before big runs (arranger builds, kit sends).
- `Send to Maschine` writes to `User Content/<Kit>/` and `Maschine 2/Groups/<Kit>.mxgrp` on the
  SD card, then creates a group in the open project — check the name before sending.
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
- Clips (the per-group song layer) can be toggled and listed but not edited from the app; MCP
  has no convert-to-clip or clip-content call. Do those on the unit.
- Bounce Stems follows the **section** arrangement (notes and MIDI in patterns), not the song
  clips layer; it refuses while the clips layer is on. Use the unit's File → Export Audio for clips.
- No USB audio: the gadget exposes network + MIDI only. Samples get in by file (Send / drag) or
  line-in.
- Real-time follow is visual only: MCP has ~20 ms control tick and is strictly sequential.
- Windows: `npm run dist:win` produces `dist/win-unpacked`; built on Noctis with shortcuts. It wasn't launched in an interactive desktop during the SSH build, so first desktop launch is unverified. Linux untested.
- No in-app settings dialog yet; endpoint via flag/env/selector and favourites in userData.
