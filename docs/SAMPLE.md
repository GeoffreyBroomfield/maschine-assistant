# Sample editor (Sample tab)

The Maschine+ `SAMPLING → EDIT` window can set the play range and the selection range, but
on the hardware it has no click-to-audition and no cursor scrubbing; the screens are not
touch. Choke is also not a sample-window setting: it lives on the Sound, and slices only get
choke behavior when they are applied with **Mono**.

The Sample tab is the Mac-side workbench for that gap:

- loads the **focused Sampler sound** from the unit's card over SSH
- draws both channels of the waveform and the slice markers already on the unit
- **click the waveform** to audition from that point (local WebAudio playback)
- **Shift-click**, right-click, or **Add slice at cursor** to split the slice at that frame
- zoom and scroll the waveform
- **Apply to new group** writes the slices with `apply_slicing(target: "group", mono: true)`

The waveform is the file from the card, not a bounce, so what you audition is the sample the
Sampler plays.

## Controls

| Control | What it does |
|---|---|
| Load focused sound | Re-reads `get_sampler`; refreshes the waveform/slices for the current Sound |
| Play from cursor / Stop | Local preview from the last click; Stop returns the cursor to the play position |
| Zoom / View | 1–32× and a scroll offset; the ruler is in the sample's time |
| Mono on apply | On by default; sends `mono: true` so each slice gets **Voice 1 / Choke Group 1** |
| Add slice at cursor | `split_slice` at the last click; marker appears immediately on the unit |
| Apply to new group | `apply_slicing` with `target: group`, `pattern_mode: none`; creates a new Group with one Sound per slice and focuses it |

The tab supports **Sampler** sounds. An `Audio` module is rejected with a clear message: the
sample editor only exists in the Sampler plug-in, as Native Instruments documents.

## Slice behavior

- Adding a marker calls `split_slice` immediately; it is one undo step on the unit. It does
  not have its own Undo button in the app — use **Shift + Pad 1** on the Maschine+ (or the
  unit's Undo) to undo a marker you do not want.
- Use **Apply to new group** to turn the slices into pads. The app does not overwrite an
  existing Group; it targets the next group index, which MCP treats as "create a new Group".
- **Mono** is what gives the slice pads their choke behavior. With Mono off the slices are
  still created, but the sampler polyphony/choke groups remain as they were.
- The app limits a slice group to **16 slices** because a Group has 16 Sound slots. A sample
  with more than 16 slices can still be edited on the unit, but cannot be applied into one
  Group from this tab.
- Existing slices are read from `get_sampler` and shown as numbered markers; the original
  sample file and the existing slices are not modified by merely loading the tab.

## Tested

The first pass loaded the focused `CHOPS 22 - 1.wav` — 22.05 s, 48 kHz, 2 channels, 16
existing slices — and drew both channels and all 16 markers. Local playback from 5.0 s was
verified through the AudioContext, and the app was launched from the Sample tab with no MCP
errors. Splitting/applying are MCP calls (`split_slice`, `apply_slicing`) behind the buttons;
the first test deliberately did not press Apply on the open project because that creates a
new Group. Save the project before testing the destructive side.

## Safety

- Fetching reads the card over SSH; no audio file is modified until you press a slice button.
- `split_slice` and `apply_slicing` are undoable on the unit, but the app cannot press the
  unit's Undo; the usual **Shift + Pad 1** applies.
- Monophonic slice application is the intended way to get the MPC-style choke behavior:
  each new pad cuts the previous one.
- The unit's own sample editor remains the only place for the other sample commands
  (Normalize, reverse, fade, zone mapping, auto sampler).
