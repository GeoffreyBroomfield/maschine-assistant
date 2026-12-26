# Maschine+ skin (Custom Resources)

The Maschine+ hardware skin is read from the SD card, not flashed. This repo carries the
recolor tool; the exported built-in/custom resources themselves are not committed (they are
Native Instruments' files).

Authoritative reference: NI's own `maschine-plus-ui-ux` skill
<https://github.com/NativeInstruments/claude/blob/main/plugins/maschine-plus/skills/maschine-plus-ui-ux/SKILL.md>.

## How it works

- Root stylesheet: `stylesheets/Maschine/HW/MaschineMH1071/MaschineMH1071Styles.txt` imports
  **60** stylesheets; **22** carry literal colours. 280 pictures belong to the Maschine+ skin.
- `EXPORT` (Settings > Advanced > Custom Resources) writes compiled-in resources to
  `Native Instruments/Maschine Resources/Built-in/<version>/` (3.7.3 = 1,213 files: 448 Lua,
  186 stylesheets, 579 PNG).
- Overlay: put changed files at the same relative path under `.../Custom/<version>/` and
  `RELOAD` (button or MCP `reload_hardware_scripts`); `set_custom_resources {enabled}`
  (`unlocked` + no dialog). `Remove`/delete the folder or turn the feature off to revert.
- The reload returns the state *before* it runs (`view_pending` / `previousVersion`); read
  again or use `get_hardware_screenshot` (960×272).

## recolour

```sh
python3 -m venv venv && venv/bin/pip install pillow numpy   # needs Pillow + numpy
venv/bin/python skin/recolor.py <Built-in/3.7.3> <Custom/3.7.3>
```

Defaults = the assistant app palette: dark `17,18,20`, light `216,219,224`,
accent `217,138,58`, ok `95,191,127`, bad `217,98,90`, blue `100,140,190`.

- Greys are mapped by luminance between dark and light.
- Saturated colours: yellow/orange → accent, red → bad, green → ok, blue → muted blue, rest →
  accent (brightness from the max channel).
- Writes 62 stylesheets + 579 pictures (3.8 MB) here; the Maschine+ root only loads a subset
  (22 stylesheets / 280 pictures) — the extra desktop-only files are harmless.
- Only `stylesheets/` and `pictures/` are copied. Lua scripts are left alone, so only the skin
  is overridden. (Script overrides are the riskier class: load failure falls back to built-ins
  and turns Custom Resources off; a crash restarts without scripts — save first.)

### Gotcha: the group/sound colour swatches

`Colors.txt` also defines the track colours: `@define $color0…$color16` and
`palette1-color*` / `palette2-color*` … blocks. These are Maschine's palette; changing them
makes the on-screen swatch disagree with the actual colour and LEDs (a group set to purple
appeared orange). **`recolor.py` exempts every `$color0..$color16` and `paletteN-colorN` line.**
Do not recolour those blocks.

### Not skinnable

- Font families: stylesheets reference `url("Shared/prg65_j.ttf")` etc., but fonts are compiled
  into the Maschine app — there is no `.ttf` in the export or on the unit. `font-size:` values
  *are* editable in stylesheets.
- Strings, sounds, product artwork.
- The 16 group/sound colours (the lookup table is compiled).
- Pad LED colours are a separate table, `Scripts/Shared/Helpers/LedColors.lua` (17 colour
  indices × 5 states, 0–127) — overridable only as a Lua script override.

## Applied state (2026-12-26)

The unit runs `Custom/3.7.3` generated with the app palette; `reload_hardware_scripts` reported
`Using Custom/3.7.3`. Screenshots: `hw-before.png`, `hw-after.png` (ambert attempt) and
`hw-matching-app.png` (final) live in the workspace `maschine-skin/` folder, not in this repo.
Revert: delete `Custom/3.7.3` or `set_custom_resources {enabled: false}`.
