# Arranging: how Maschine's song model works, and what the Arranger tab does

The confusion this document exists to remove: "scene", "section", "clip" are three different
things, and only two of them are the same layer.

## The four nouns

```
Sound (pad)  →  Pattern  →  Scene  →  Section  →  Timeline
              one group's   one column   one entry on     the song
              loop          in Idea      the Timeline
                            Space
```

- **Pattern** — one group's loop (drums, bass, keys…), 16 per group. Edit notes here.
- **Scene** — one *combination*: the pattern each group plays. A scene is a column in **Idea
  Space**. Intro / Verse / Hook / Fill are scenes. Scenes are what you trigger live.
- **Section** — a **scene placed on the Timeline with a length**. `auto_length` = as long as
  the longest pattern in the scene, or fixed bars. The song is a list of sections.
- **Clip** — the other timeline layer: **one group's** block, freely positioned and trimmed.
  This is the DAW-like one. See "Clips" below.

So a song built from sections is:

```
Intro(4)  Verse(8)  Hook(8)  Fill(1)  Verse(8)  Hook(8)  Outro(4)
```

Positions are contiguous — section N starts where N−1 ends. You don't place sections at
arbitrary times; you order them and set their lengths.

## Sections = whole-block arrangement (what the tab edits)

A section is **homogeneous**: it plays the same scene for its whole length. To make the last
bar of a verse different you can't cut the section — instead:

1. duplicate the scene **with patterns** (`edit_scene duplicate with_patterns:true`), or
   duplicate the pattern (`edit_pattern duplicate`),
2. change the copy (e.g. a drum fill),
3. split the timeline: a 7-bar section of Verse + a 1-bar section of Verse-Fill.

`make_unique` on a section gives that section its own scene copy so edits don't affect other
sections using the same scene.

### What the Arranger tab does

- **Scenes (left):** list with group/section counts and `shared`; `New`, `Dup` (with patterns),
  `Del`, `Use` (focus on the device); rename; per-group pattern dropdowns → **Apply to scene**
  (`set_scene {patterns}`). Double-click = focus the scene.
- **Timeline (right):** blocks per section, width = length in bars at 64 px/bar (bar =
  `arrange_grid_ticks`, 3840 at 4/4).
  - drag a **scene** row onto the timeline → insert a section there
    (`create_section` + `after_section_index`, or move-to-0 when dropped before the first);
  - drag a **section** onto another → reorder (`edit_section move`; remove-and-insert);
  - drag a section's **right edge** → resize (quarter-bar snap → `set_section length_ticks`,
    `auto_length:false`);
  - buttons: `Section`, `Dup`, `Left`, `Right`, `Unique`, `Del`;
  - per-section editor: scene (or empty), bars, auto checkbox.
- **View:** `Idea Space` / `Timeline` mirror `set_arranger view` on the unit; `song clips`
  toggles the clip layer.
- **Follow:** poll `get_transport` at ~20 Hz (single-flight — MCP is sequential) and interpolate
  `playhead_ticks` with tempo between samples; marker shown in timeline view when sections
  exist. It's visual only; the unit keeps the clock.

## Clips = per-group arrangement (unit-side; not editable here)

The second layer, from the Maschine manual *Working with Patterns and Clips*:

- **Convert to Clip** a single pattern, **Convert to Clips** a whole scene (SHIFT+SCENE → Knob 2
  scene → Button 3 CONVERT; or right-click → *Convert to Clips*; ⌘. / Ctrl+. ), or the loop
  brace.
- A clip can be **trimmed**: adjust Start (left edge), Length, Reposition, Duplicate, Double,
  Clear (keeps the clip, removes events), Delete, Rename, Colour. Clips are per group and can be
  placed **anywhere** on the timeline, so you can e.g. drop only the drums for two bars.
- Focus follows the focused pattern/clip (`C` toggles); the Pattern Editor edits the focused
  clip's content. The song-layer switch plays clips instead of section patterns.
- The app can list/toggle clips and move/resize them through `list_clips` / `set_clip` /
  `edit_clip`, but MCP has **no convert-to-clip** and no clip-content editing — do that on the
  unit.

## Bounce Stems

The Stems panel (right side of the Arranger) renders the section arrangement to WAV stems
without a DAW or a virtual audio device. Each group can be a **Group stem** (one file,
post-group FX) or **Per sound** (one file per Sound that plays, before group FX). The macro
flattens the sections into a song-length temporary pattern per group, calls MCP
`export_audio`, downloads the WAVs over SSH and trims each to the arrangement length.

It follows **sections and patterns** only: if the song clips layer is on it refuses, and clip
arrangements should use the unit's File → Export Audio. Set the unit's export options to WAV,
48 kHz, 32-bit float, Normalize off and Loop Optimize off first. Full details, limits and the
test results are in [STEMS.md](STEMS.md).

## Hardware quick reference (from the manual)

- Ideas vs Song: `SHIFT + IDEAS (Song)`; in Song view, button 1 = Ideas, button 2 = Song.
- Scene mode: press-and-hold `SCENE (Section)`; `APPEND` then tap pads to append scenes as
  sections.
- Clips: `SHIFT + IDEAS` → button 2 `SONG` → button 2 `CLIP`; `CREATE` (button 5).
- Move a section: select in Song view, nudge with the encoder / grid (Arrange Grid).
- Auto length: turn on for the section (`set_section auto_length:true` in MCP).

## Demo data

The project used for parity checks had 2 groups, 1 empty scene, 0 sections, 0 clips;
`get_arranger` showed `view: idea_space`, `arrange_grid_ticks: 3840`, `song_layer: false`,
`idea_space_playing: true`, 960 ticks/beat. Sections created for tests were removed and
focus/view restored.
