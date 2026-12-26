# Bounce Stems

![Stems panel in the Arranger](stems-panel.png)

The **Stems** panel in the Arranger tab renders the section arrangement to WAV stems, without
a DAW, a virtual audio device, an aggregate device, or the optional Tap plug-in. It is the
offline companion to the unit's own *File → Export Audio*: same arrangement, but per group you
choose whether that group becomes one stem or one stem per Sound.

## What you get

For every group in the project the Stems panel has a mode:

- **Group stem** — one stereo WAV for the whole group, through its group FX.
- **Per sound** — one stereo WAV for each Sound (pad slot) that actually plays in the
  arrangement. Silent pads are skipped, and the file is named `Group - Sound`.

A per-sound stem is taken at the Sound output, so it does not contain group-bus FX. Group
stems are post-group FX and pre-master. Master FX stay for the DAW mix.

## Before you bounce

On the Maschine+, open **File → Export Audio** and set the options the MCP has no tool for:

- **Type:** WAV
- **Sample rate:** 48 kHz (recommended; the trimmer works at other rates)
- **Bit depth:** 32-bit float, recommended
- **Loop Optimize:** off
- **Normalize:** off
- **Split by Section:** off

The macro sets the source itself (group or sound), so Source does not matter. The other
options are the unit's global audio export settings and are used for every stem render.

Why 32-bit float: the engine runs above 0 dBFS on loud material. Integer exports clip at
full scale, and the macro will change the balance if **Normalize** is on, because it normalizes
each stem separately. On the default 16-bit settings a two-group test arrangement clipped the
loud drum group (3,156 full-scale samples), and the app reported it. The live float master for
that section peaked at 1.487, so the signal genuinely exceeds 0 dBFS. The app's 32-bit float
trimming path was verified with a synthetic float WAV.

The project also needs:

- an arrangement made of **Sections** on the Timeline (Idea Space alone is not enough);
- the **song clips layer off** — the macro follows section patterns, not clips, and refuses
  while the clips layer is on;
- **SSH access** on the unit and a key on this computer (the same requirement as Send to
  Maschine). The app downloads the rendered files over SSH.

The macro stops the transport if it is playing. Save the project first if you have something
to lose: the macro adds temporary items and undo steps to the open project. The **Project** tab's
auto-snapshot checkbox can take a local project/sample snapshot before each bounce; see
[PROJECT.md](PROJECT.md).

## Steps

1. Arrange the scenes as sections on the Timeline, on the unit.
2. In the app, open **Arranger**. The **Stems** panel is on the right.
3. For each group pick **Group stem** or **Per sound**.
   - A chopped loop you want as one file: slice it on the unit (`SAMPLING → SLICE → APPLY`)
     and use **Group stem** for its group.
   - A drum group you want to rebalance pad by pad: use **Per sound**. If the slices were
     applied to separate Sounds, each chop is a separate stem; if they are zones inside one
     Sound, that Sound is one stem.
4. Press **Bounce Stems**. The status line shows reading, rendering and downloading progress.
5. Press **Open folder** when it appears.

Output lands in:

- macOS: `~/Documents/Maschine Assistant/Stems/<project> <YYYY-MM-DD HH-MM-SS>/`
- Windows: `Documents\Maschine Assistant\Stems\<project> <YYYY-MM-DD HH-MM-SS>\`

## How it actually works

1. It reads the sections and their scenes, the per-section pattern for every group, the
   pattern lengths, and the groups' sounds (skipping empty sound slots).
2. It reads the note and MIDI events of every source pattern once. This needs the pattern
   focused. It focuses a section that already uses that pattern in its scene, so focusing the
   pattern changes no scene.
3. It creates one new temporary scene, **Stems Temp**, and a temporary pattern in every group.
   The scene is not referenced by any section.
4. For each group it copies the arrangement's events into that group's song-length temporary
   pattern:
   - every section uses its own pattern for that group;
   - a pattern is repeated until the section length is filled, and truncated at the section
     end (the same behaviour the Timeline showed in testing);
   - a group absent from a section's scene is silent there;
   - positions are moved to the section's position, so the temporary pattern is the whole song.
5. It renders with MCP `export_audio`:
   - group mode: `level: "group"`;
   - per-sound mode: `level: "sound"` for each Sound with events.
6. For each rendered file it downloads it over SSH, trims the WAV at the arrangement length
   (the unit appends a tail/loop beyond the last bar), scans for full-scale samples, and
   renames it to `Group.wav` or `Group - Sound.wav` (collisions get ` (2)`).
7. It deletes the temporary patterns and scene, then restores the original view, focused
   section or scene, group and sound.

The render uses the unit's MCP **export_audio**, which renders the focused pattern of a group
or a sound. It is the same audio path as the engine; the Tap experiment independently
validated the exports against the live master output.

## What it does not carry

- **Clip / song-layer arrangements.** If the clips layer is on the macro refuses. Use the
  unit's own File → Export Audio for that material.
- **Parameter automation, clip edits and other layers outside pattern events.** Only note and
  MIDI events are copied. MIDI CC, pitch bend and pressure are copied; note probability is not
  preserved (non-muted rolled notes are copied as always-on; muted notes are skipped, and the
  status says so).
- **Master FX.** Stems are pre-master. Put the master chain in the DAW.
- **The tail after the last bar.** The export's extra time contains a loop restart; the macro
  trims to the arrangement length.
- **Tempo changes.** The trim length and the pattern repetition use the project tempo
  (`get_project`). A tempo that changes during the arrangement is not followed.

## Validation from the first test

A two-group, four-section arrangement (18 s at 120 BPM; Group A1 kick+snare, Group B1 bass;
two scenes, one group absent from one scene, a 2-bar pattern shown for 4 bars in one section,
a 2-bar pattern truncated to 1 bar in another) was bounced with:

- Group A1: **Per sound** (kick and snare, 2 stems)
- Group B1: **Group stem** (1 stem)

Results:

- 3 files, all at the requested **18.000 s** after trimming.
- All three stems downloaded without error; the temporary scene and patterns were removed and
  the project was restored to two scenes, two patterns in Group A1, one in Group B1, four
  sections, with focus restored.
- Summed stems against a live master Tap capture of the same arrangement: per-section
  correlation 1.000 after a few samples of local alignment; gap/loop/truncation timing
  matched. The global alignment is 0.988 because the live transport and the offline render
  do not share a sample clock; peaks match at 1.4873.
- Repeating the bounce with Group A1 as **Group stem** at the temporary 16-bit default
  triggered the clipping warning, as intended.

The test arrangement and temporary patterns were removed afterwards; the project is back to a
single empty group, one empty scene, no patterns, no sections.

## Troubleshooting

- **Button disabled:** no sections yet, or the song clips layer is on.
- **"No SSH helpers":** the browser dev server is active, not the desktop app.
- **SSH failure:** check SSH Access on the unit; `ssh root@<unit>` should work without a
  password; the app reuses the key already set up for Send to Maschine.
- **"hit 0 dBFS and clipped":** set Bit depth to 32-bit float and bounce again.
- **"left untrimmed":** the export was not WAV (or an unsupported WAV format). Set Type to WAV;
  the file will otherwise keep the unit's loop tail.
- **If a previous run crashed:** groups may still have a pattern named `Stems Temp` and the
  Idea Space a scene named `Stems Temp`. Delete those on the unit (or through the Tools tab);
  the app creates them fresh each run.
- **A failed download** leaves the originals under
  `/run/media/mmcblk0p1/.maschine-assistant-stems-<id>` on the unit, and the status says so.
