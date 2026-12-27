# Sample editor (Sample tab)

The Maschine+ `SAMPLING → EDIT` window can set the play range and the selection range, but
on the hardware it has no click-to-audition, no keyboard pad mapping, and no non-destructive
slice-point workflow. Applying slices to pads is a commitment: after that, the sampler's
slice points are no longer a scratchpad.

The Sample tab is the Mac-side chopper for that gap. The unit loads and trims the source;
the assistant edits slice points, previews them against a bar grid and metronome, and only
then pushes a copy back into a Group.

- loads the **focused Sampler sound** from the unit's card over SSH
- reads the loop in **bars** — the `Bars` field plus sample length derive the loop BPM and
  the bar/beat/16th ruler (`1.1.1` means bar 1, beat 1, 16th 1)
- draws both channels and the local slice markers
- **click the waveform** to audition; **Shift-click** or right-click adds a local marker
- **QWERTY 4×4** auditions the first 16 slices:
  `1 2 3 4` / `Q W E R` / `A S D F` / `Z X C V`
- views and edits the loop against a BPM grid and a **click**
- **Push to group** uploads a copy, applies the local slice markers to that copy, and targets
  the Group selected in the tab. It does **not** create a new Group unless you choose one.
- source WAV is never modified; a local slice recipe is kept per source path

The waveform is the file from the card, not a bounce, so what you audition is the sample the
Sampler plays.

## Workflow

1. On the unit, load and trim the loop, then focus its Sound.
2. Open the Sample tab. The loop is read from the focused Sampler.
3. Set **Bars** to the loop length (default 8). The ruler and click follow the derived
   **Loop BPM**; the project tempo is kept separately as the target for a later warp.
4. Add/remove/nudge local slice points while listening with the bar ruler and click.
5. Pick the target **Group** (defaults to the source Group; Group B is used in place, no
   automatic Group C).
6. Press **Push to group**. The app saves the project, uploads a source copy, writes the
   slice points onto the copy, and applies them with Mono/choke into the target Group.

## Controls

| Control | What it does |
|---|---|
| Load focused sound | Re-reads `get_sampler`; refreshes the waveform and the loop's existing unit markers |
| Play from cursor / Stop | Local preview from the last click or marker |
| Loop + click | Plays the loop with the click on/off per the checkboxes and the Loop BPM |
| Bars | Loop length in bars; changing it derives Loop BPM from the sample length |
| Loop BPM | Source-loop tempo; changing it updates the Bars readout from the sample length |
| Zoom / View | 1–32× and a scroll offset; the ruler is bar numbers |
| Group | Target Group for Push; defaults to the current Group |
| Mono/choke | On by default; Push applies `mono: true` so each slice gets Voice 1 / Choke Group 1 |
| Add slice | Adds a local marker at the cursor (no unit call) |
| Remove marker / Clear slices | Local-only edits; source and unit slice state are untouched |
| Push to group | Saves the project, uploads a source copy, applies markers to the copy, replaces the target Group's Sounds with the slices |

## Keyboard

The Sample tab must be active and focus must not be in a text field.

| Key | Action |
|---|---|
| `1-4`, `Q W E R`, `A S D F`, `Z X C V` | Audition slices 1–16 |
| `Space` | Play/stop the loop with the click |
| `M` | Click on/off |
| `L` | Loop on/off |
| `←` / `→` | Move the cursor by one 16th |
| `Shift+←` / `Shift+→` | Nudge the selected marker by one 16th |
| `Enter` | Add a local marker at the cursor |
| `Delete` / `Backspace` | Remove the selected marker |
| `Tab` / `Shift+Tab` | Select next/previous marker |
| Click a marker | Select it (clicking elsewhere auditions) |

## Slice behavior

- Slice markers are **local only**. The app does not call `split_slice` while you edit.
- **Clear slices** leaves one full-length slice and saves that choice to the per-source local
  recipe. It never touches the source file.
- The app limits a group push to **16 slices** because a Group has 16 Sound slots. Local
  markers beyond that cannot be pushed; clear or merge first.
- **Push** uploads a uniquely named copy into the source's folder, loads it into the target
  Group's first Sound, writes the local markers on that copy, then calls
  `apply_slicing(target: "group", mono: ...)`. The target Group's existing Sounds are
  replaced. No automatic new Group is created.
- A second Push to the same Group works; the copy is reloaded and the markers are reapplied.
- The app saves the project before Push. Save failures are reported and the push is aborted.
- The app's local recipe is stored in `localStorage` keyed by the source path. It is the
  non-destructive record of the slice points; the source WAV and its unit slice state stay
  as they were.

## Bars vs seconds

The ruler, cursor readout, and messages are in `bar.beat.16th` form. The `Bars` field is the
loop length; from that and the sample duration the app derives the loop tempo. The loop is
therefore always shown as the number of bars you enter, and the click runs at that loop
tempo. The project tempo is remembered as the target tempo for the later warp/time-stretch
stage; the chop stage does not silently retime the audio.

## Tested

Loaded the focused `/run/media/mmcblk0p1/Native Instruments/User Content/CHOPS/CHOPS 69 - 1.wav`
(8 bars at the derived 76.78 BPM), added four local bar-aligned markers, auditioned slices
through the QWERTY mapping, played the loop with the click, and pushed the result into an
empty Group B. The four resulting Sounds had Voice 1 and correct per-slice play ranges;
Group count stayed at two (no Group C). The original WAV remained present. A second push to
the same Group also succeeded. The test project and its sample copies were removed afterward.

## Not yet

- Time-warp / tempo quantize to the project target BPM is not implemented in this tab yet.
  This is the chop stage; the target project tempo is preserved for that later stage.
- The unit's own sample editor remains the place for Normalize, reverse, fade, zone mapping,
  auto sampler, and trimming the source before loading.
