# Drum tagging (Tags tab)

The Maschine+ browser can filter samples by NKS type, subtype and character, but the
standalone UI has no tag editor. User-sample tags live in the unit's SQLite library
database (`/ni/db3-database/komplete.db3`), in `k_sound_info_category` linking a
`k_sound_info` row to a `k_category` row. The Tags tab writes those rows from the Mac
over SSH; it never modifies or renames the WAV files.

## What the automatic pass uses

The pass is deliberately conservative. It tags only:

- a **folder name** that contains a clear drum type (`Kicks`, `Snares`, `Claps`, `Hats`,
  `Open Hats`, `Percs`, `Toms`, `Cymbals`, `Bass`, `808`, `Vox`, `FX`, `Breaks`, …), or
- a **filename** with a clear type followed by a take number (`Clap 17 …`, `Tom 10 …`,
  `Kick 04 …`, `808 02 …`, optionally after a short pack prefix such as `TBE - `).

It leaves ambiguous material for review: abbreviations (`KW SNZ`, `JBlaze BD01`, `OHat`),
unique pack names (`DA VINYL FACTORY`), melodic one-shots without a type, and
`Other samples` loops. Multi-type folders are skipped rather than guessed. Existing tags
are never overwritten.

Tags map to the library's own taxonomy, for example:

| Text | Tag |
|---|---|
| kick / kick drum | Drums → Kick |
| snare | Drums → Snare |
| clap | Drums → Clap |
| open hat | Drums → Hi-Hat Open |
| hat / hi-hat | Drums → Hi-Hat |
| percussion / shaker | Drums → Percussion |
| tom / cymbal / SFX | Drums → Tom / Cymbal / SFX |
| 808 | Bass → Sub Bass |
| bass | Bass → Synth |
| vox / acapella | Vocal |
| break / drum breaks | Breaks |

## Flow

1. **Scan drum tags** runs `tools/drum_tags.py plan` over SSH against the unit's DB. It reads
   only; the response contains summary counts, the proposed tag counts, per-kit unmatched
   counts and the unmatched sample list.
2. **Export review CSV** writes the unmatched rows (`id`, `name`, `kit`, `file`, `note`) so
   they can be triaged without guessing in the automatic pass.
3. **Apply high-confidence tags** stops `maschine.service`, backs up the whole
   `/ni/db3-database` directory to `~/Documents/Maschine Assistant/backups/drum-tags-<timestamp>.tgz`,
   runs `tools/drum_tags.py apply --expect <count>` as a single transaction, chowns the DB
   files back to `ni-maschine`, then starts Maschine again. The app restarts; the card stays
   mounted. The expected-count guard aborts if the DB changed since the scan.
4. **Rescan** (library) is safe: tags survive a full library rescan. A restart also survives.

The first applied pass on 2026-12-27 wrote **4,449** high-confidence tags to the indexed
drum library, with **2,131** samples left for review and the 7 pre-existing tags untouched.
The bigger unmatched piles were DA VINYL FACTORY (711), KANYE WEST DRUM LIBRARY 1.0 (415),
The Crate vol.5 (189) and Step Ya Game Up Vol. 1 (152).

## Safety / rollback

- This is an unsupported database edit, not an NI feature. Back up before changing rules.
- To roll back: stop Maschine (`systemctl stop maschine.service`), restore the directory
  from the backup tarball into `/ni/db3-database`, start Maschine.
- Stop/start goes through the unit's service so the watchdog stand-in remains fed; do not
  kill `maschine-headless` directly.
- The pass has no manual per-sample tagging UI yet. The review CSV is the handoff for the
  cases the rules intentionally leave alone.
