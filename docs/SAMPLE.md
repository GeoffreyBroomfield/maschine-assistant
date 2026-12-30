# Sample editor (Sample tab)

The Maschine+ `SAMPLING → EDIT` window can set the play range and the selection range, but
on the hardware it has no click-to-audition, no keyboard pad mapping, and no non-destructive
slice-point workflow. Applying slices to pads is a commitment: after that, the sampler's
slice points are no longer a scratchpad.

The Sample tab is the Mac-side chopper for that gap. The unit loads and trims the source;
the assistant edits slice points, previews them against a bar grid and metronome, and only
then pushes a copy back into a Group.

- loads the **focused Sampler sound** from the unit's card over SSH
- reads the loop in **bars** — Auto bars detects the loop length from the onset envelope,
  then derives the loop BPM and the bar/beat/16th ruler (`1.1.1` means bar 1, beat 1, 16th 1)
- shows an even, adaptive BPM grid: bar, beat and 16th lines, with 16ths hidden when they
  would be too dense
- draws both channels and the local slice markers; slice markers are cyan, the grid is
  neutral gray and the selected marker is white so the two cannot be confused
- keeps all editing controls in the toolbar at the top, above the waveform
- **click the waveform** to audition; **Shift-click** or right-click adds a local marker
- **drag a cyan marker** (or its handle) to move an existing slice; hold **Shift** while
  dragging to snap it to the 16th grid
- **QWERTY 4×4** auditions the first 16 slices:
  `1 2 3 4` / `Q W E R` / `A S D F` / `Z X C V`
- views and edits the loop against a BPM grid and a **click**
- **16 slices** divides the loop into 16 equal local slices in one click; drag any marker
  afterward
- **Detect slices** finds transients with spectral-flux onset detection and lays down the
  strongest points as local markers, capped at the 16-slice Group limit; the **Sense** slider
  controls how many transients are considered
- **Warp** time-stretches the loop to the **Target BPM** with **Rubber Band**, using the
  R3 fine engine by default; the warped preview becomes the copy that Push sends
- **Quantize** uses the current slice markers as warp anchors, maps them through a
  Rubber Band **time map** onto the selected **Grid** at the selected **Strength**, and
  renders the result with the R3 fine engine by default
- **Push to group** uploads a copy, applies the local slice markers to that copy, and targets
  the Group selected in the tab. It does **not** create a new Group unless you choose one.
- source WAV is never modified; a local slice recipe is kept per source path

The waveform is the file from the card, not a bounce, so what you audition is the sample the
Sampler plays.

## Workflow

1. On the unit, load and trim the loop, then focus its Sound.
2. Open the Sample tab. The loop is read from the focused Sampler.
3. Let **Auto bars** detect the loop length, or set **Bars** manually. The ruler and click
   follow the derived **Loop BPM**; the project tempo is kept separately as the target for a
   later warp. For `Think 3-162.wav`, Auto bars reads **4 bars at 162.00 BPM**.
4. Set **Target BPM** and pick an **Elastic** engine, then **Warp** if the loop needs to
   move to the project tempo. The source on the card is untouched; the preview and Push use
   the warped local copy. Target BPM and Elastic stay editable; pressing Warp again
   re-renders from the original source.
5. Add/remove/nudge local slice points, press **16 slices** for a grid, or press **Detect
   slices** for transient-based markers. Then pick a **Grid** and **Strength** and press
   **Quantize** to pull the marked points onto the grid; drag the markers to refine.
6. Pick the target **Group** (defaults to the source Group; Group B is used in place, no
   automatic Group C).
7. Press **Push to group**. The app saves the project, uploads the current copy, writes the
   slice points onto it, and applies them with Mono/choke into the target Group.

## Controls

| Control | What it does |
|---|---|
| Load focused sound | Re-reads `get_sampler`; refreshes the waveform and the loop's existing unit markers |
| Play from cursor / Stop | Local preview from the last click or marker |
| Loop + click | Plays the loop with the click on/off per the checkboxes and the Loop BPM |
| Auto bars | Detects the bar count from the onset envelope and sets Loop BPM from it; reloading a sound also runs this automatically |
| Bars | Loop length in bars; changing it derives Loop BPM from the sample length |
| Loop BPM | Source-loop tempo; changing it updates the Bars readout from the sample length |
| Zoom / View | 1–32× and a scroll offset; the ruler is bar numbers |
| Target BPM | Project tempo; the Warp target |
| Elastic | Rubber Band engine: **Fine · R3** (default), **Fast · R2**, or **Drums · R2 crisp 6** |
| Warp | Renders the loop at Target BPM with Rubber Band. Change Target BPM or Elastic and press Warp again; every render starts from the original source and keeps the current slice fractions |
| 16 slices | Divides the loop into 16 equal local slices in one action |
| Detect slices | Spectral-flux transient detection; places local markers at the strongest transients (keeps the strongest 15, so 16 slices max) |
| Sense | Detection sensitivity; low is stricter, high finds more transients |
| Grid | Quantize grid: 1/4, 1/8, 1/16 (default), 1/32 |
| Strength | 0–100%; 100 snaps anchors all the way to the grid, 50 moves them halfway |
| Quantize | Uses the current slice markers as Rubber Band time-map anchors and renders the quantized loop at Target BPM. Re-applying with another Strength/Grid uses the original anchor positions |
| Cut mode | Toolbar selector: **Split into two equal slices** places one middle marker locally; **Trim to first half** / **Trim to second half** render a half-length local WAV and reset the loop to one slice; **Warp to double BPM** warps the loop to half its duration |
| Cut | Runs the selected Cut mode on the current local copy; trims are non-destructive and become the copy Push sends |
| Group | Target Group for Push; defaults to the current Group |
| Mono/choke | On by default; Push applies `mono: true` so each slice gets Voice 1 / Choke Group 1 |
| Add slice | Adds a local marker at the cursor (no unit call) |
| Remove marker / Clear slices | Local-only edits; source and unit slice state are untouched |
| Push to group | Saves the project, uploads a source copy, applies markers to the copy, replaces the target Group's Sounds with the slices |

## Slice modes

These mirror the usual Split / Grid / Detect / Manual sample-editor model:

- **Split (manual)** — click the waveform, then **Add slice** at the cursor.
- **Grid** — **16 slices** divides the loop evenly.
- **Detect** — **Detect slices** runs spectral-flux onset detection. The test loop finds 46
  transients at Sense 0.50; the strongest 15 become the 16 slices.
- **Manual edit** — drag a marker to move a boundary; Shift-drag snaps to 1/16.

Detection is local and non-destructive; it never writes slice points to the unit.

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
| Drag a marker | Move it freely; hold Shift while dragging to snap to 16ths |

## Slice behavior

- Slice markers are **local only**. The app does not call `split_slice` while you edit.
- **Clear slices** leaves one full-length slice and saves that choice to the per-source local
  recipe. It never touches the source file.
- The app limits a group push to **16 slices** because a Group has 16 Sound slots. Local
  markers beyond that cannot be pushed; clear or merge first. **Detect slices** therefore
  keeps the 15 strongest detections and leaves the boundary at 0 and the sample end.
- The toolbar at the top is the complete editor; right-click and Shift-click are shortcuts,
  not requirements. The **Push** button is the only primary action.
- Markers now have visible handles and an `ew-resize` cursor on hover; dragging updates the
  two adjacent slice ranges live and writes the recipe on release.
- **Push** re-probes USB and Wi-Fi first (USB is not assumed after the unit sleeps), then
  uploads a uniquely named copy into the source's folder, loads it into the target Group's
  first Sound, writes the local markers on that copy, then calls
  `apply_slicing(target: "group", mono: ...)`. The target Group's existing Sounds are
  replaced. No automatic new Group is created.
- After applying, Push clears the target slots' inherited **mute** and **audio-mute** flags
  and resets each slice pad's level/pan/output to the default Group routing. A target pad
  that was muted before the Push will not leave a hole in the new slice map.
- If the open project has never been saved, Push creates a timestamped `.mxprj` in
  `Maschine 3/Projects` first; it does not upload against an unsaved New Project.
- A second Push to the same Group works; the copy is reloaded and the markers are reapplied.
- The app saves the project before Push. Save failures are reported and the push is aborted.
  An unsaved `New Project` gets a timestamped project file; an already-saved project is
  overwritten in place.
- The app's local recipe is stored in `localStorage` keyed by the source path. It is the
  non-destructive record of the slice points; the source WAV and its unit slice state stay
  as they were.

## Quantize / warp anchors

**Quantize** is the Audio-Bend-style half of the layer: the current interior slice markers are
the anchors. Each anchor is converted from its fraction of the loop to the target timeline,
snapped to the selected grid (1/4, 1/8, 1/16 or 1/32), blended by **Strength**, and written
into a Rubber Band time map. The markers then land at the snapped target frames. With
Strength 0 the render is uniform; with 100 the anchors land exactly on the grid. Changing
Grid or Strength and pressing Quantize again reuses the pre-quantize anchors instead of
re-quantizing already-snapped points.

A 1/4 grid can merge close anchors, reducing the slice count; the anchor base is retained so
a later 1/16 pass can restore the finer points. Editing, adding, removing, detecting or
re-slicing clears the anchor base.

## Elastic / warp

Warp is a uniform tempo change for the whole loop: `Target BPM` versus the detected Loop BPM.
It runs through **Rubber Band 4** (bundled on Windows, `brew install rubberband` on macOS), not
the per-transient SoX method that sounded grainy. `Fine · R3` is the default; `Fast · R2` is quicker and `Drums · R2 crisp 6` selects
Rubber Band's drum-oriented R2 preset. The rendered file is local; the source WAV on the card
is never overwritten. `Push` uses the warped copy and scales the local slice markers with it.
Target BPM and Elastic remain editable after a warp; **Warp** re-renders from the original
source each time, so you can audition tempo/engine choices without reloading.

Quantize is the time-map/transient-anchor path; it uses the current slice markers as the
anchors. A separate warp-anchor layer independent of slice boundaries is not yet exposed.
The unit's own sample editor remains the place for Normalize, reverse, fade, zone mapping,
auto sampler and trimming.

## Bars vs seconds

The ruler, cursor readout, and messages are in `bar.beat.16th` form. The `Bars` field is the
loop length; from that and the sample duration the app derives the loop tempo. The loop is
therefore always shown as the number of bars you enter, and the click runs at that loop
tempo. The project tempo is remembered as the target tempo; Warp is explicit and never happens
silently.

## Tested

Auto bars read `/run/media/mmcblk0p1/Native Instruments/User Content/Loops/90s Jungle Folder/Think 3-162.wav`
as **4 bars at 162.00 BPM** (5.926 s), producing four equal bar sections. **16 slices** then
produced 16 equal local slices in one click, and **Warp** with **Fine · R3** rendered the
4-bar loop at **120 BPM** in exactly 8.000 s; the marker positions scaled with it. Changing
Target BPM to **150** and re-warping produced exactly 6.400 s, and changing Elastic to
**Drums · R2 crisp 6** then re-warping also worked with the 16 markers preserved. Detect
slices found 46 transients on `Think 3-162` at Sense 0.50 and produced 16 slices from the 15
strongest; Sense 0.10 found 18 and Sense 0.90 found 63. Quantize at 1/16 and 100% put all 15
anchors on the grid; re-applying at 50% moved them halfway; a 1/4 pass merged close anchors
and reduced the slice count to 12. The 4-slice
push test into an empty Group B produced four Sounds with Voice 1 and correct per-slice play
ranges; Group count stayed at two (no Group C), the original WAV remained, and a second push
to the same Group also succeeded. The toolbar, QWERTY audition, loop metronome, adaptive grid
and marker dragging (with Shift snap) were checked in the running app.

## Not yet

- Arbitrary warp anchors separate from the slice markers are not yet a separate layer.
  Quantize uses the current slice markers, so those markers are the transform points.
- The unit's own sample editor remains the place for Normalize, reverse, fade, zone mapping,
  auto sampler, and trimming the source before loading.
