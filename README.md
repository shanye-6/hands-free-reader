# Hands-Free Page Turner

A reader you control without touching anything — built for the
[Presage SmartSpectra SDK Challenge: Round Two](https://dev.to/challenges/presage-2026-12-09)
(accessibility + interactive categories).

Cooking with flour on your hands, playing an instrument, recovering from an
injury, or reading a teleprompter: your hands are busy, but your face and
breathing are right there.

| Signal (SmartSpectra) | Gesture | Action |
|---|---|---|
| `face.blinking` | Double blink (two blinks < 700 ms apart) | Turn to next page |
| `face.expression` (HAPPY) | Smile held ≥ 600 ms at ≥ 60 confidence | Pause / resume auto-scroll |
| `breathing.rate` | Breathing faster than ~18/min | Auto-scroll eases to 0.4× until it settles |
| `cardio.pulseRate` | — | Shown in the signal panel (context only) |

Sample texts included: a recipe, sheet-music practice notes, and a
teleprompter script.

## How it works

The SmartSpectra Node SDK has no browser build, so it runs in a small local
Node server (`lib/live.mjs`). The server requests the breathing, cardio, and
face metric bundles, normalizes each `metrics` event into a small packet
(`lib/signals.mjs`), and streams packets to the page over Server-Sent
Events. The page (`public/index.html`) runs the gesture state machine and
the reader UI.

Input paths (all documented by Presage):

- **Live camera** — `sdk.useCamera(CameraSelection.default)`
- **Recorded video file** — `sdk.useFile(path)` (set `PRESAGE_VIDEO_PATH`);
  the SDK plays the file through the same pipeline as a live camera
- **Custom frames** — `useCustomInput()` + `sendFrame()` is the documented
  path for caller-owned capture; the integration layer is structured for it
  but this prototype uses the two paths above

## Install and run

Requires Node.js ≥ 20.

```bash
# Demo mode (no key, no camera — simulated signals, labelled in the UI)
npm start
# open http://127.0.0.1:4173
```

Live mode with real SmartSpectra signals:

```bash
npm install @smartspectra/node-sdk   # native runtime, a few hundred MB
PRESAGE_API_KEY=your_key npm start   # key from physiology.presagetech.com

# …or measure from a recorded video instead of a camera:
PRESAGE_API_KEY=your_key PRESAGE_VIDEO_PATH=/path/to/face.mp4 npm start
```

Supported platforms for the SDK: macOS Apple Silicon, Linux x64/ARM64
(glibc ≥ 2.35), Windows x64. The SDK validates the API key against the
Presage service, so live mode needs network access; there is no offline
mode.

Verified against `@smartspectra/node-sdk` 3.5.0 (installed 2026-12-22;
~346 MB with all platform runtimes, 94 MB for linux-x64 alone): the
constructor options (`apiKey`, `requestedMetrics`, `enableTelemetry`),
`useFile(path)`, `useCamera(CameraSelection.default)`,
`useCustomInput()` + `sendFrame(buf, w, h, stride, PixelFormat.kRGB, tsUs)`,
and the `metrics` / `validationStatus` / `processingStatus` / `error`
events all match `lib/live.mjs` as written — no code changes needed.

**API key handling.** The key is passed in plaintext to the SDK
constructor; the native runtime then validates it server-side (Bearer
auth to Presage's `cont-api.physiology.presagetech.com`, plus a
`/device/pair` provisioning call). There is no supported way to inject
the key at the HTTP layer from outside the process, so keep it in a
local `.env` / environment variable on the machine that runs the SDK —
never in git, never in chat.

**Known environment caveat (verified with a fake key, 2026-12-22).** On a
machine behind a TLS-intercepting egress proxy, the SDK's bundled
libcurl rejects the proxy certificate (`SSL certificate problem: self
signed certificate in certificate chain`, `PEER_FAILED_VERIFICATION`)
and ignores `SSL_CERT_FILE` / `SSL_CERT_DIR` / `CURL_CA_BUNDLE`, so key
validation cannot complete there regardless of the key. The pipeline
itself starts (`processingStatus` advances, auth retries every ~5 s with
`Usage verification failed. Status code: 0`). Run live mode on a normal
network (e.g. the user's own computer), or allowlist
`cont-api.physiology.presagetech.com` for TLS passthrough on the proxy.

## Camera consent and data handling

- **Consent first.** The page opens with a consent gate explaining what is
  measured and why. No session starts until the user agrees; declining
  leaves a fully usable manual reader.
- **Local processing.** Frames are processed on the user's machine by the
  SmartSpectra SDK. This app does not upload, record, or store video. The
  server binds to `127.0.0.1` only.
- **What leaves the device:** the SDK contacts Presage to validate the API
  key. SDK telemetry is explicitly disabled (`enableTelemetry: false`).
  This app sends no frames and no signal values anywhere.
- **One-click stop.** “Stop camera” ends the SDK session immediately.
- **Recorded-video mode** (used for the demo video, since the build machine
  has no camera) feeds a consented recording through `useFile()`; the UI
  badge shows `LIVE — SmartSpectra (file)` so it is never presented as a
  live camera. Demo mode is likewise labelled `DEMO MODE` throughout.
- **Not a medical tool.** Signals only drive page controls. No diagnosis,
  treatment, monitoring, or health claims of any kind.

## Project layout

```
server.mjs          local server: static page + SSE signal stream
lib/live.mjs        SmartSpectra SDK integration (camera / file input)
lib/signals.mjs     metrics -> UI packet normalization + demo simulator
public/index.html   consent gate, reader, signal panel, gesture logic
ARTICLE_OUTLINE.md  DEV submission outline
```

## Troubleshooting: zero face/cardio packets on headless Linux

The expression, blink, and cardio models need a Vulkan compute device.
On a headless/cloud Linux box without a GPU they may silently emit zero
packets while breathing still works. Install software rendering:

```bash
sudo apt-get install -y mesa-vulkan-drivers   # provides llvmpipe
```

Verified in GitHub Codespaces: before, only breathing packets; after,
blink/expression/pulse all streamed from the same recorded video.
