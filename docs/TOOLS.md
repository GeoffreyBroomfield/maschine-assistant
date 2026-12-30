# Assistant tool modules

External tools live in the **Tools** workspace and are declared in `tools/modules.json`.
The renderer builds the sidebar entries and the generic tool page from that manifest; nothing
about Co-Producer is hard-coded into the page.

## Manifest

```json
{
  "modules": [
    {
      "id": "coproducer",
      "name": "Co-Producer",
      "icon": "plug",
      "kind": "vst-host",
      "description": "Output Co-Producer hosted inside Maschine Assistant. Drop audio here to upload it into the focused Maschine+ Sound.",
      "plugin": "C:\\Program Files\\Common Files\\VST3\\Co-Producer.vst3",
      "helper": "Co-Producer Bridge.exe",
      "helperPaths": [
        "../coproducer-bridge/build/CoProducerBridge_artefacts/Release/Co-Producer Bridge.exe"
      ]
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `id` | Stable key used in IPC and the tab id (`tool:<id>`). |
| `name`, `icon`, `description` | Sidebar/toolbar text and an inline SVG icon name. |
| `kind` | `vst-host` currently launches a native embedded host. `drop` is a future drop-only module (no native surface) for sample services such as Splice. |
| `platforms` | Optional process platform allowlist (`win32`, `darwin`, `linux`). The module is hidden elsewhere; Co-Producer is `win32` only until a Mac helper exists. |
| `plugin` | VST3 path passed to the helper. |
| `helper`, `helperPaths` | Helper exe name and candidate paths. Resolution order: `ASSISTANT_TOOL_<ID>_HELPER`, bundled resources (`resources/tools/<id>/`), `tools/<id>/` beside the app, manifest `helperPaths`, then legacy Co-Producer build paths. |
| `accept` | Optional list of audio extensions for documentation/filtering. |

Every module gets the same drop zone. Dropped audio goes through the Assistant's existing
upload path (`User Content/Maschine Assistant Drops`) and loads into the focused Sound through
MCP, so a new tool does not need to implement transfer code.

## Native helper contract (`vst-host`)

The Assistant starts the helper with:

```text
Co-Producer Bridge.exe --embed --parent=<HWND> --plugin=<path-to.vst3>
```

The helper creates a hidden/visible native child window under the Assistant HWND and speaks
newline-delimited JSON over stdio.

Events from the helper:

```json
{"type":"ready","plugin":"Co-Producer 1.6.1 [VST3]","width":400,"height":700,"audioError":""}
{"type":"error","message":"..."}
```

Commands to the helper:

```json
{"type":"bounds","x":210,"y":98,"w":400,"h":700,"vx":210,"vy":54,"vw":400,"vh":615}
{"type":"show"}
{"type":"hide"}
{"type":"quit"}
```

`x/y/w/h` is the full `#tp-native` rectangle in web-content space; `vx/vy/vw/vh` is the part
visible after clipping against scroll containers and the viewport. The helper keeps the native
host window at the clipped visible rectangle (so it never draws over the footer or header) and
offsets the plugin editor inside it, which lets the embedded editor scroll with the page. The
helper also finds Electron's `Chrome_RenderWidgetHostHWND` sibling to correct for the native menu
bar offset and raises itself above Electron's web-content child window.

The renderer reports the frame every animation frame while a native tool is active; the main
process forwards it to the helper. Switching pages or opening the command palette hides the
native window and restores it on return.

## Adding a tool

1. Add an entry to `tools/modules.json`.
2. For a VST3 tool, reuse `Co-Producer Bridge.exe --embed --plugin=<path>` or supply a helper
   with the same stdio contract. Use `ASSISTANT_TOOL_<ID>_HELPER` to point at a build while
   developing.
3. For a web/sample-service tool (Splice and similar), add a new `kind` and a matching branch in
   `toolOpen` in `index.html`; the shared drop zone and upload path already work.
