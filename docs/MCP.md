# Maschine+ MCP — measured notes

Tested against **Maschine 3.7.3 (R0)** standalone, 2026-12-26. Everything here was exercised on
the unit; where a doc and the unit disagreed, the unit wins and it's noted.

## Protocol

- Streamable HTTP JSON-RPC at `http://<unit>:3019/mcp`, **no auth**.
- `POST initialize` → `Mcp-Session-Id` response header; send it on every later request.
- Responses are JSON or SSE (`data:` lines). Tool results come as
  `content: [{type:'text', text:'...'}]` plus `structuredContent` when the server provides it —
  prefer `structuredContent`.
- **117 tools** at this version.
- **Writes must be sequential.** Parallel requests close the socket (`SocketError: other side
  closed`); the app does one call at a time.
- **~20 ms floor per call** on both transports (`get_transport`, `list_sections` p50 20.0 ms) —
  that's the unit's control tick, not the link. USB p95 20.5 ms; Wi-Fi p95 96–119 ms.

## Transport

`get_transport` → `{ playing, recording, tempo, playhead_ticks, loop_active, loop_begin_ticks,
loop_length_ticks, idea_space_playing }`. `ticks_per_beat` = 960; a 4/4 bar = 3840 ticks (also
`get_arranger().arrange_grid_ticks`).

`start_transport` / `stop_transport` / `restart_transport` / `set_loop` / `set_playhead_position`
/ `set_tempo {bpm}`.

## Library browser

Hierarchy is **product → bank → subbank → results**.

- `list_browser_products {filter?}` → `{ tab, file_type, products:[{name, vendor, group}] }`.
  User tab: *Battery, Maschine Central, User Content*; `User Content` banks are top-level
  folders under `User Content/` on the SD (`drums`, `CHOPS`, `Loops`, project packs…).
- `set_browser` changes, **in this order**: `tab`, `file_type`, `search_text`, `product`, `bank`,
  `subbank`. Empty string selects all. Names are case-insensitive. It starts a search and
  **fails while a search is running** — retry.
- `get_browser {limit=1..100 (default 20), offset=0}`. Poll until `busy === false` (and
  `scanning === false` after `rescan_library`).
  Response keys: `attributes, bank, banks, busy, file_type, file_types, focused_index, offset,
  prehear, product, result_count, results, scanning, search_text, subbank, subbanks, tab`.
  `banks` is **empty until a product is selected**.
  Results: `{index (global), name, file (absolute device path), product, bank, subbank, selected}`.
- Select / prehear: `select_browser_item {index}` (selects and plays a preview when prehear is
  on) + `set_prehear {enabled, level, stop}`. `set_browser` has **no** `index` argument.
- Load onto the device: `load_browser_item {index, group_index?, sound_index?, discard_changes?}`
  — without `discard_changes` it refuses while the project has unsaved changes.
- `rescan_library` returns an error ("A library scan is already running") if one is in flight;
  poll `scanning` instead.

## Groups, patterns, notes

- `list_groups` → groups `{index, group_id, name, color, focused, muted, sound_count}`.
- `list_patterns {group_index}` → `{patterns:[{index, name, color, event_count, length_ticks,
  focused}], focused_pattern_index, ticks_per_beat, group_id, group_index}`.
- `create_pattern {group_index}` → `{pattern_index, pattern_id, patterns, ...}`; `edit_pattern
  {action: focus|duplicate|delete|clear|move, group_index, pattern_index}`; `set_pattern {name,
  color, length_ticks, pattern_index}`.
- `add_notes {sound_index, notes:[{position_ticks, pitch, length_ticks, velocity}], replace?}` —
  **`position_ticks` / `length_ticks`**, not position/length. Notes go into the **focused
  pattern** of the focused group: call `focus_group` + `edit_pattern focus` first, or use
  `sound_id` from an earlier result. Velocity 1–127 (default 100); length defaults to the step
  grid.
- `get_notes {sound_index}` → `{notes:[{position_ticks, pitch, length_ticks, velocity}]}`.
- `get_events` / `set_events {events:[{index, probability 0–100, muted}]}` / `delete_events
  {indices}` — `set_events` only edits probability/mute, not positions.

## Scenes (Idea Space)

- `list_scenes` → `{focused_scene_index, view, scenes:[{index, name, color, focused, patterns:
  [{group_index, group_id, pattern_index, pattern_id}], scene_id, section_indices, shared}]}`.
- `create_scene {}` → appends an empty scene, returns `{scene_index, scene_id, scenes, ...}`.
- `set_scene {scene_index, patterns?: [{group_index, pattern_index|null}], name?, color?}` —
  `null` removes the group's pattern; pattern changes are one undo step.
- `edit_scene {action: focus|duplicate|delete|clear|make_unique, scene_index?, with_patterns?}`.
  Duplicating **without** `with_patterns` shares the original's patterns; `make_unique` breaks
  the sharing.

## Sections (the Timeline / song)

- `list_sections` → `{focused_section_index, view, ticks_per_beat, sections:[{index (Scene
  Manager slot), position_ticks, length_ticks, auto_length, name, color, focused, scene_index,
  scene_id, scene_shared, section_id, patterns}]}`.
  Positions are **contiguous**: a section starts where the previous one ends.
- `create_section {scene_index?, scene_id?, after_section_index?, new_scene?, keep_focus?}` →
  appends by default, returns `{section_index, section_id, sections, ...}`.
- `set_section {section_index, scene_index ( -1/null = empty), length_ticks, fine?, auto_length?,
  name?, color?}` — length snaps to the pattern grid (or step grid with `fine`); `auto_length`
  follows the longest pattern.
- `edit_section {action: focus|duplicate|remove|move|make_unique, section_index,
  to_section_index?}`. **`move` is remove-and-insert, not a swap**: `[A,B,C]` move 0→2 =
  `[B,C,A]`. `make_unique` copies the scene so edits don't ripple to other sections.
- `set_arranger {view: 'idea_space'|'timeline', song_layer?, arrange_grid?, arrange_grid_snap?,
  duplicate_scenes_with_patterns?, link_scenes_on_duplicate?}` — the view switch is applied by
  the engine after the call (`view_pending: true` in the response).

## Clips (song layer, optional)

- `list_clips {group_index}` → `{clips:[{index, position_ticks, length_ticks, event_count,
  focused}], focused_clip_index, song_layer, ticks_per_beat, ...}`.
- `create_clip {group_index, position_ticks}` — empty song clip snapped to the bar, one bar or
  up to the next clip, focuses it, turns the song layer on.
- `set_clip {group_index, clip_index, position_ticks? / start_ticks? / length_ticks?, snap?}` —
  position moves, start trims the left, length the right.
- `edit_clip {action: focus|duplicate|double|delete}`; `set_arranger {song_layer:true}`.
- Not in MCP: converting patterns/scenes/loop to clips, and editing a clip's contents (that's
  the Pattern Editor in Clip view on the unit).

## Sound / sampler parameters (used by Kit → Send)

- `load_into_sound {path, group_index?, sound_index?}` — path is an absolute path **on the
  unit**; returns `{sampler, audio_module, plugin_errors, ...}`.
- Volume/pan are mixer settings: `set_sound_routing {group_index, sound_index,
  audio_output:{level 0..1, pan -1..1}}`. They are **not** plug-in parameters.
- `set_sound_properties {name?, color?}` renames/recolours the sound.
- `get_chain` → slots; the Sampler is slot 0. `get_parameters {level:'sound', group_index,
  sound_index, slot_index (required), page_index?}` → `{pages:[{index, name, parameters:[...]}]}`.
  Sampler pages (3.7.3):
  0. Voice Settings / Engine — **Polyphony** (enum `Legato,1,2,4,8,16,32,64`), Pitchbend, Mode
  1. Pitch / Envelope — **Tune** (−36..36), Start, Reverse, **Type** (`One-shot/AHD/ADSR`);
     AHD adds **Attack, Hold, Decay**; ADSR adds **Attack, Decay, Sustain (0–1, displays `1.00`),
     Release**
  2. FX / Filter
  3. Modulation — Attack/Hold/Decay, Pitch/Cutoff/Drive/Pan
  4. LFO
  5. Velocity / Modwheel
- `set_parameter {level, group_index, sound_index, slot_index, page_index, name|parameter_index,
  display|value}` — display strings like `"1"`, `"0.00"`, `"ADSR"`, `"5 ms"`, `"150 ms"`,
  `"0.50"`. Names repeat across pages — always pass `page_index`.
- **No choke-group parameter is exposed by MCP.** (The pad LED colours come from
  `Scripts/Shared/Helpers/LedColors.lua`; not this API.)

## Files: sample upload and groups

MCP has no file-transfer call. `Send to Maschine` does:

1. `ssh root@<host> "mkdir -p <dir> && cat > <dir>/<file>"` (key auth; the app's `unit:upload`
   pipes the file over stdin). Sample lands in
   `/run/media/mmcblk0p1/Native Instruments/User Content/<Kit>/<file>`.
2. `rescan_library` (tolerate "already running"), wait until `get_browser().scanning` false.
3. `create_group` → `{index, group_id, ...}`; `set_group_name {group_index, name}`.
4. per pad: `load_into_sound`, `set_sound_routing`, `set_sound_properties`,
   `set_parameter` (polyphony, tune, type, envelope).
5. `save_group {group_index, path: "…/Maschine 2/Groups/<Kit>.mxgrp", overwrite: true}`.
6. `rescan_library` again so the new group shows in the browser.

Measured end-to-end with a one-pad AHD kit: routing 0.8 / −0.5, Tune 3.00, Polyphony 1,
Attack 5 ms, Hold 150 ms, Decay 200 ms, `MA App Parity.mxgrp` saved.

## USB gadget and interfaces (measured)

- Unit `/sys/kernel/config/usb_gadget/g1/functions`: `ecm.usb0` (macOS network),
  `rndis.usb0` (Windows network), `midi.usb0` (USB MIDI). **No UAC audio function is configured.**
  The kernel does have `usb_f_uac2.ko`, `g_audio.ko` and `u_audio.ko` under
  `/lib/modules/5.15.189-rt87-yocto-preempt-rt/kernel/drivers/usb/gadget/` but does not load them;
  adding a UAC2 function and routing the engine's output to it is an unverified path, not ruled out.
- Mac: `en5 192.168.99.89/24` ↔ unit `usb1 192.168.99.1`; `usb0` 192.168.199.1 is not reachable
  from this Mac. Unit Wi-Fi is 2.4 GHz 802.11n at 150 Mbit/s PHY (radio on `wlp1s0`).
- CoreMIDI: `MASCHINE Plus` source and destination. CoreAudio: **no** Maschine device.
- Throughput (RAM-backed TCP, 200–300 MB): Wi-Fi 29–33 Mbit/s down / 41–51 up, ping 9–16 ms;
  USB 339–340 down / 310–311 up, ping 0.76 ms.


## Export audio and arrangement playback (measured 2026-12-26)

- `export_audio {directory, level:"group"|"sound", group_index, sound_index?}` renders the
  **focused pattern** of the group or the sound. It ignores the section arrangement; use the
  unit's own File → Export Audio for the arrangement's clip/song features.
- File names include the group/sound and the pattern name:
  `Group A1 - <pattern> - 120.wav` or `Test Kick - <pattern> - 120.wav`.
- The format comes from the unit's audio export settings (not exposed in MCP). The test unit's
  default was WAV, 48 kHz, 16-bit. 16-bit clips when the group peaks past 0 dBFS (one drum group
  had 3,156 full-scale samples); 32-bit float is the setting to use for stems. Normalize acts
  per exported file.
- The exported file is **longer than the pattern**. A 4-bar (8 s) pattern gave a 10 s file; an
  18 s song-length temp pattern gave 20–22 s depending on the group. The extra time contains a
  loop restart, not silence. Trim at the arrangement length.
- Section playback: a group absent from a scene is silent in that section; a pattern shorter
  than its section loops (2-bar pattern in a 4-bar section played twice); a pattern longer than
  its section is truncated at the section end (2-bar pattern in a 1-bar section did not reach
  its second-bar kick). After the last section the playhead continues and the audio is silent.
- `get_events` only takes `sound_id` / `sound_index`; despite the description mentioning
  `pattern_index` / `clip_index`, extra arguments are rejected in 3.7.3. It reads the **focused
  pattern** of the focused group.
- `edit_pattern {action:"focus"}` is safe only when the pattern already belongs to the focused
  scene (in the Timeline, the focused section's scene). Focusing a pattern from another scene
  puts it in the focused scene. To read a pattern's events, focus a section that already uses
  its scene, then focus the pattern.
- `create_pattern` puts the new pattern in the focused scene (or the focused section's scene
  in the Timeline), so the flatten macro creates a dedicated unreferenced scene first.


## Project save / load and backups (measured 2026-12-26)

- `save_project {path, overwrite}` **changes the open project's file path and name** when it is
  given a different path. Saving to the current path is an in-place save. `get_project.file` can
  be null for a new project.
- `save_project_with_samples` writes the project and a `"<basename> Samples"` folder next to it
  and returns `samples_folder`. It also repoints the open project's sample references at those
  copies. That is useful for a self-contained project, but it is an invasive way to take a
  backup; the Project tab uses plain `save_project` and copies the referenced sample paths.
- A `.mxprj` is binary, not XML/JSON, but it contains absolute sample paths as plain strings. A
  regex over the file found `/tmp/ma-snap-test Samples/Kick 8-Ball 1.wav`, matching
  `get_sampler`'s zone path. The Project tab merges that scan with every sound's `get_sampler`
  sample paths and stores a manifest.
- `load_project {path, discard_changes}` loads a `.mxprj`. It fails while the open project has
  unsaved changes unless `discard_changes` is passed. Loading the same content from a copy
  returned new group and pattern ids; the sample path still pointed to the path recorded in the
  file (absolute), not the copy location. Restore therefore writes samples and the project back
  to their original paths.
- The SD card mount at `/run/media/mmcblk0p1` **does not support `chown`** (`Operation not
  permitted`). Files created there by root are `root:disk` and group-writable; `ni-maschine` (uid 808, gid 808) is also a
  member of `disk` (gid 6). After restoring a project file as root, an
  MCP `save_project` to that path still succeeded.
- Atomic upload used by Send/restore: write `.name.part-<ts>-<rand>` in the same directory,
  `mv -f` to the final name, best-effort `chown`. A failed upload leaves the previous file
  intact; a successful test left no `.part-*` file.

## Chain, library, products and previews (measured 2026-12-28)

- `get_chain {level}` → `{level, slots:[{index, name, plugin, slot_id}], group_index/group_id?,
  sound_index/sound_id?}`. Sound level shows slot 0 `Sampler`; a group can carry several
  internal effects; master had EQ + Transient Master on the test unit. `list_internal_modules` →
  `{instruments:[...10], effects:[...25]}`. `list_available_plugins {kind}` →
  `{kind, plugins:[{name, vendor, format}]}` (duplicates across VST/VST3 stay separate);
  Custom VSTs on the SD card appear here too (`Tap` was listed as an effect).
- `create_module {name, level, ...}` and `add_plugin {name, kind, vendor?, format?, level, ...}`
  take `position` to insert and `slot_index` is `create_module`-only for replace. `add_plugin`
  is append-or-insert; replacing a plug-in is remove (`remove_plugin`) then add at the same
  position. `move_plugin {from_index, to_index}` reorders. `list_custom_vsts` →
  `{directory, plugins:[{kind, name, vendor, version, format}], failed}`; `rescan_custom_vsts`
  loads every plug-in once. `set_custom_vsts {enabled}` switches the feature.
- `list_clips` returns `{clips:[{index, position_ticks, length_ticks, event_count, focused}],
  focused_clip_index, song_layer, ticks_per_beat}`. `create_clip` at 9 bars (30720 ticks) created
  one bar (3840 ticks); `set_clip` changed pos to 34560 and len to 7680; `edit_clip duplicate`
  put the copy at 42240. Deleting the clips left `song_layer` state restorable through
  `set_arranger`. Clip contents remain unit-only.
- **Pattern focus trap:** `get_events` / `get_notes` read only the focused pattern. Creating a
  temporary pattern in group 1 and deleting it left Scene 1 pointing at the next pattern (index
  1) instead of the original — `set_scene` restored the mapping. Any test that creates a pattern
  in a scene should snapshot and restore the scene's `patterns` list. The app's **Focus
  pattern** button warns and focuses explicitly.
- `get_notes` / `get_events` notes use `position_ticks` / `length_ticks` (not `position` /
  `length`); the app map was corrected.
- `list_products {installed_only:true, wait_seconds:0}` → `{count, products, store}` with
  `store` an object like `{state:'ready'|'fetching'|..., age_seconds}`. `wait_seconds` blocks
  Maschine while waiting; use 0 for installed-only and a short wait (10 s max in the UI) when
  checking the store. `get_product_tasks` → `{available, installing, uninstalling, tasks}`.
- `get_browser_item_previews {index}` → `{index, name, preview, product, library, generated}`,
  each path `{path, exists}` or `null`; on the unit's selected User Content sample neither
  preview nor generated existed. `get_content_paths` → `{factory, user, scanning}`.
  `get_location_issues` → `{has_location_issues, groups}`.
- `store_performance_data {directory, overwrite}` writes the five CSVs into an existing
  directory on the unit. On the non-beta test unit `audio_load.csv`, `gui_fps.csv` and
  `gui_paint.csv` were 0 bytes; `cpu_util.csv` and `ram_mb.csv` had data. `set_performance
  {recording}` controls the recorder; `get_performance` reports `records_audio_load:false`.
- `export_midi {path, group_index, level:'group'|'sound', sound_index?, overwrite}` writes the
  focused pattern of the group/sound; measured files were 517 B (group) and 217 B (sound) for
  group 1 pattern 0. It focuses the group/sound but not the pattern.
- The schema exposes `save_sound {path, group_index, sound_index}`, `import_group {path,
  group_index, with_routing?}` (same absolute-unit-path convention as `save_group`),
  `new_project {discard_changes}` and `save_project_with_samples {path, overwrite,
  delete_unused}`; those four were not exercised in the 2026-12-28 pass.

## Modulation, parameter snapshots and performance (measured 2026-12-26)

- `get_parameters` pages can have **sparse indices**. Page 0 of the test Sampler returned
  Polyphony index 0, Pitchbend index 3 and Mode index 4. `set_parameter` with
  `parameter_index: 1` failed: "There is no parameter at page 0, index 1." Use the returned
  `index`, not the array position. The app's knob writer was fixed accordingly.
- `get_modulation` returns the focused pattern's `steps` (`position_ticks`, `value`),
  `has_modulator`, the parameter and the pattern/tick context. `add_modulation` accepts
  `steps: [{position_ticks, value}]`; it created a step and a return-to-zero step 240 ticks
  later (values 0.5 at tick 0 and 0 at tick 240; -0.5 at 1920 and 0 at 2160). `clear_modulation`
  removed the modulator and all its modulation. Add/clear accept `sound` or `group` only.
- Parameter snapshots are project-wide, not project files: `store_parameter_snapshot {index,
  replace}` stores all parameter values on index 0–63, `recall_parameter_snapshot`,
  `delete_parameter_snapshot`; `get_perform_settings` lists stored and focused snapshots,
  bank count, morph settings, perform grid and retrigger. The snapshot objects are
  `{bank, index, pad}`; there are no names. `set_perform_settings` writes morphing, morph
  time/mode/grid, perform grid and retrigger.
- Searching the 117 tool names and descriptions found **no** choke, swing or macro tool or
  parameter. `get_performance` returned CPU load in percent (3.2–4.3 idle), audio overload
  count 0, four processing threads and `audio_engine_active: true`; `get_master_routing`
  returned `meter_level` (linear current peak). `get_group_routing` and `get_sound_routing`
  carry their own `meter_level`. There is no clip-count field and `export_audio` is synchronous,
  so there is no render queue to poll.
