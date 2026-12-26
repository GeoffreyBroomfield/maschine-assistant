# Tap — a live audio tap over the USB link

Proof of concept, 2026-12-26: a pass-through VST3 effect that sends the audio of the Maschine+
chain it sits in over UDP on the USB Ethernet link. On the master chain it is a stereo print;
on group chains it would be stems (this proof uses one fixed destination and port).

## Status

Working. Built with the Maschine+ SDK 2.4.0 (Docker on the Mac), installed on the SD card,
added to the master chain over MCP, and recorded on the Mac while the unit played a four-bar
kick pattern at 120 BPM.

The capture was 15 s: **5,622 packets, 719,616 frames at 48 kHz, zero missing frames, zero
duplicates, zero out-of-order packets.** Aligned against the same pattern's `export_audio`
render (group stem, 48 kHz/16-bit, 10 s):

- best alignment: 1 sample
- L/R correlation: 0.999987 / 0.999990
- residual RMS: 0.001103 against a signal RMS of 0.234518 (about -46.5 dB)
- one kick around 4.03 s differs by a sample; peak levels matched (0.84759 vs 0.84756)

Not measured yet: end-to-end latency, CPU load, long-run stability, a DAW bridge. The Mac has
no virtual audio device installed, so the receiver here writes a 32-bit float WAV.

## How it works

- VST3 effect, one stereo input and output, one parameter **Stream** (default 100%).
- `process()` copies input to output unchanged and pushes the frames into a lock-free
  single-producer/single-consumer ring (16,384 frames).
- A sender thread pops 128-frame blocks, prefixes a 20-byte little-endian header and sends
  them over UDP with `MSG_DONTWAIT`.
- Header: `MTAP`, `seq`, `firstFrame`, `sampleRate`, `channels`, `frames`; then float32
  interleaved stereo frames.
- Destination is currently `192.168.99.89:30193` — the Mac's USB Ethernet address. (WiFi
  would also carry the bandwidth; the USB link's 0.76 ms ping makes it the sane one.)

The first build had the classic ring-buffer bug: `pop()` copied in one block and did not wrap,
so memory past the end of the ring was sent once every ring length (0.34 s). The fix copies
the wrapped part in a second block.

## Build

The cross-toolchain is the Yocto SDK from Maschine+ Lab, and it runs from Docker on the Mac.

1. Clone `nativeinstruments/maschine-plus-sdk-examples`.
2. Copy `TapPlugin.cpp` and `CMakeLists.txt` into `plugins/tap/`, and add
   `add_subdirectory(plugins/tap)` to the root `CMakeLists.txt`.
3. Put the SDK installer next to `docker/Dockerfile` (the ARM64 one on Apple silicon).
4. `docker build -t maschine-plus-sdk docker`
5. `docker run --rm -v "$PWD":/src maschine-plus-sdk`

The bundle is `build/docker/VST3/Release/Tap.vst3`; the build runs the Steinberg validator
(47 tests) and ctest.

## Install on the unit

1. Copy `Tap.vst3` to `/run/media/mmcblk0p1/Native Instruments/VST/` (SD card).
2. Settings → SYSTEM → ADVANCED → **Custom VSTs** → on. On this unit the setting key is
   `EnhancementCustomVst` in `/home/ni-maschine/.config/Native Instruments/Maschine 3.yaml`.
3. `ni-system-tools-cli vst scan "/run/media/mmcblk0p1/Native Instruments/VST"` (or the
   on-screen RESCAN).
4. MCP: `add_plugin {"level":"master","name":"Tap","format":"VST3","kind":"effect"}`.

## Receiver

```
node tap-receiver.js 15 tap.wav 30193
```

Writes a 32-bit float WAV and prints packet/frame/drop stats.

## Test caveats

- The tap sits in the master chain after the master's input (the group sum). The export
  comparison was against an exported group stem; with no master effects loaded they agreed.
- The transport ran about 10 s while the export was 10 s; the pattern itself was 8 s and
  looped. The export's extra 2 s contains the next bar's kick, as does the live transport.
- The reference was 16-bit PCM, so a tiny residual is expected; -46 dB is below that.

## Files

- `TapPlugin.cpp` — the plug-in (MIT, built on the Maschine+ SDK examples)
- `CMakeLists.txt` — drop-in for `plugins/tap`
- `tap-receiver.js` — the Mac-side receiver
