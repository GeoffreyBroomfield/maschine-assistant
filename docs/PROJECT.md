# Project snapshots and safe uploads

![Project tab](project-tab.png)

The **Project** tab is the safety net: it copies the open project's `.mxprj` and every
referenced sample into a local snapshot, lists those snapshots, and puts one back. An optional
checkbox takes a snapshot automatically before **Send to Maschine** and **Bounce Stems**.
Separately, sample uploads now stage to a temporary name and rename into place.

## What a snapshot is

A project snapshot is one folder:

```
Documents/Maschine Assistant/Snapshots/<project name>/<YYYY-MM-DD HH-MM-SS>/
  project.mxprj
  manifest.json
  samples/
    Kick 8-Ball 1.wav
    ...
```

`manifest.json` records the original remote project path, every sample's original remote path,
the local copy name, sizes, whether each sample downloaded, and a `complete` flag.

The project file stores absolute sample paths. So the snapshot does not rely on
`save_project_with_samples` (which copies samples beside the saved project and rewrites the
open project's references to those copies); it scans the fetched `.mxprj` for audio paths and
also asks `get_sampler` for every sound's sample paths, merges them, and downloads each file
over SSH. Restore writes the samples back to those original paths first, then the project file,
then calls `load_project`.

## Snapshot now

- The project must have a saved `.mxprj` on the unit. A brand-new unsaved project has no file
  to copy; save it once on the unit first.
- If the open project has unsaved changes, **Snapshot now saves them to the current file**,
  then copies it. That is the only way to capture the current state; the button's hint says so.
- The list shows only locally stored snapshots, so it still works with the unit disconnected.
  The detail pane reads the manifest and lists the sample manifest and any missing sample.
- **Restore selected** asks for confirmation, uploads the samples, uploads the project file,
  and reloads it with `discard_changes`. The open project's unsaved changes are discarded.
- Snapshots are not a diff tool. The `.mxprj` is a binary format, not XML/JSON; this is a
  backup and restore, not a merge.

## Auto-snapshot

The checkbox **auto-snapshot before Send to Maschine and Bounce Stems** is off by default and
persists in `localStorage`. When it is on, both actions call the same snapshot routine first.
If the snapshot cannot be made — usually because the project has no saved file, SSH is down, or
a sample cannot be copied — the risky action stops and reports the failure rather than
proceeding without its safety net. The snapshot requires the project saved on the unit; save a
new project once before relying on auto-snapshot.

## Restore details

1. Confirm the dialog; if the open project has unsaved changes the warning says so.
2. Upload each snapshot sample back to its original remote path, atomically.
3. Upload the `.mxprj` to its original path, atomically.
4. `load_project {path, discard_changes: true}`.
5. Refresh the Project tab.

A sample that cannot be overwritten but is already present (for example factory content on a
read-only mount) is left in place and reported as a warning, not a hard failure. A sample that
is missing from the snapshot, or missing on the unit and impossible to upload, is reported.
After a restore on the SD card the project file can still be saved from MCP (`save_project`
succeeded in the test); the SD filesystem does not support `chown`, so uploaded files remain
owned by `root:disk`, which the Maschine user can write through its `disk` group.

## Atomic uploads

`unit:upload` now does:

```
mkdir -p <dir>
if cat > <dir>/.<name>.part-<ts>-<rand>; then
  mv -f <dir>/.<name>.part-<ts>-<rand> <dir>/<name>
  chown ni-maschine:ni-maschine <dir>/<name> 2>/dev/null || true
else
  rm -f <dir>/.<name>.part-<ts>-<rand>
  exit 1
fi
```

A dropped SSH connection leaves the real file untouched (a `.part-*` file may remain). The
ownership step is best-effort because the SD card's filesystem rejects `chown`; permissions on
the card are group-writable. The same helper backs **Send to Maschine** and snapshot restore.

## Test results

Measured on the unit on 2026-12-26:

- A test project with one loaded Kick 8-Ball sample, one pattern and one parameter snapshot
  produced a snapshot with `1/1` samples and a 370.5 KB manifest. The copied sample and project
  were both restored into the original paths.
- Clobbering the group name and then restoring the snapshot brought back the group name, the
  pattern, the sample reference and the stored parameter snapshot. The restored project opened
  with a new group id, as `load_project` does.
- A project saved on the SD card was snapshotted, clobbered, restored, and saved again with
  `save_project` after the restore: all succeeded.
- With auto-snapshot on, **Bounce Stems** created a snapshot and then bounced a one-section,
  one-group arrangement to a 4-second stem.
- The atomic upload test left only the final file, with no `.part-*` file behind.

## Limits

- No snapshot deletion UI yet; delete local folders in Finder/Explorer.
- No project diff and no merge. Binary `.mxprj`; the snapshot is a restore point.
- Restore targets the original absolute paths. It is not a relocation tool for a project moved
  to a different folder or a different unit.
- A snapshot can be `incomplete` if a referenced sample could not be downloaded; it is listed
  and its detail says which sample is missing.
- The project must have a `.mxprj` file on the unit. `save_project_with_samples` is not used by
  this feature because it changes the open project's sample references.
- The current plugin/sample errors from `load_project` are reported by the MCP tool and shown
  in the Project tab.
