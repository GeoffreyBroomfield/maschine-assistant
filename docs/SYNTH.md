# Synth controls: modulation, parameter snapshots and metering

![Synth tab](synth-mod.png)

The Synth tab reads the focused sound's plug-in pages and writes knobs back through
`get_parameters` / `set_parameters`. It now also carries the focused pattern's modulation and
the project's parameter snapshots and perform settings. A low-rate meter/CPU strip is in the
footer of every tab.

## Parameter pages

`get_parameters` pages can have **sparse parameter indices**: page 0 of the test Sampler had
Polyphony at index 0, Pitchbend at index 3 and Mode at index 4. The old knob renderer passed the
array position (0, 1, 2) as `parameter_index`, so the second and third knobs asked for
parameters that do not exist; MCP rejected them. The renderer now uses each parameter's own
`index`. That fix was verified by moving Pitchbend to 0.6 and reading the page back.

## Modulation

The controls under the knobs read, add to and clear **pattern modulation** for one parameter of
the focused sound's or group's focused pattern (`get_modulation`, `add_modulation`,
`clear_modulation`).

- **Parameter** lists the automatable parameters on the current page. If the page has none,
  the controls are disabled.
- **Read modulation** shows `has_modulator`, the step list and a small lane. The lane's x-axis
  is the focused pattern length (7680 ticks in the test); each point's y position is the step
  value, -1..1.
- **Position / Value / Add step** adds one step. Maschine adds a return-to-zero step after an
  isolated step, so adding 0.5 at tick 0 produced steps at 0 (0.5) and 240 (0); adding -0.5 at
  1920 produced the same pair at 1920 and 2160.
- **Clear modulator** removes the parameter's modulator and its modulation in all patterns of
  the sound or group (it is one undo step and asks first).

This is **pattern modulation**, not a song-length automation lane: `get_modulation` only reads
the focused pattern, and `add_modulation` only accepts `sound` or `group` levels (not master).
There is no macro tool and no swing tool in this MCP version. The UI exposes the modulation
that exists rather than inventing macros.

## Parameter snapshots and perform settings

`get_perform_settings` describes the project-wide parameter snapshots:

- each snapshot is addressed by an index 0–63 (`bank * 16 + pad`);
- `focused_snapshot` / `focused_snapshot_bank` identify the last recalled one;
- `snapshot_bank_count`, `snapshot_lock`, morphing settings, the perform grid and retrigger are
  returned.

The controls in the Synth tab:

- **Index** selects the index; **replace** allows overwriting an occupied one.
- **Store** calls `store_parameter_snapshot` with all current parameter values as one undo
  step. An occupied index without **replace** is an MCP error.
- **Recall** calls `recall_parameter_snapshot`. The audio engine applies the values after the
  call returns; the tab re-reads the knobs shortly afterwards.
- **Delete** calls `delete_parameter_snapshot`.
- **morph**, morph time/mode/grid, **perform grid** and **retrigger** write
  `set_perform_settings`. Morphing can be on with a time and mode; `perform_grid` is the
  "when a triggered scene/section starts" grid and `retrigger` restarts the target from its
  beginning.
- The output pane lists the focused snapshot, bank count, morph/perform settings and the
  stored snapshots.

The snapshot UI does not invent names: the tool returns only `{bank, index, pad}`. Parameter
snapshots are separate from the **Project** tab's `.mxprj` snapshots.

## Footer telemetry

Every tab has a footer with:

- **engine on/off**: `get_performance.audio_engine_active`;
- **CPU %**: `get_performance.cpu_load_percent`;
- **overloads**: `get_performance.audio_overload_count` since the last audio graph change;
- a **master peak bar and dB**: `get_master_routing.meter_level`, a linear current peak.

The footer polls every second (two sequential MCP calls), pauses while the page is hidden or a
snapshot/bounce is busy, and stops quietly when the connection is down. `meter_level` is the
only meter the API exposes; there is no clip-count field and `export_audio` is synchronous, so
there is no render queue to watch. The Stems macro's WAV scan remains the way to count clipped
exported samples.

Test measurements: CPU displayed between 3.2% and 4.3%, overloads 0, master meter −∞ dB while
idle. The test did not run audio through the master; the footer was verified against the live
`get_performance` / `get_master_routing` fields and the UI math was checked with a
non-zero meter value.

## Limits

- Modulation is per focused pattern; it is not song-level automation.
- Add/clear modulation: sound and group only. Read: sound, group and master.
- No macro, swing or choke API was found in `tools/list` (117 tools); those stay dead ends.
- Parameter snapshots are unnamed and use the 0–63 pad indices.
- The meter is the master output peak at the 1 Hz poll rate, not a fast meter or a clip
  detector.
