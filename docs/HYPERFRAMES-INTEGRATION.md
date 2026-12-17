# HyperFrames integration

## Compatibility foundation

- Working branch: `hyperframes-integration`
- Base: `main` at `ec1c151de0876a08b9ada47cea777a74d53317ba`
- Electron is pinned to `45.6.1`; the official Electron release table reports embedded Node.js `24.23.0`, which satisfies HyperFrames' Node.js `>=22.19` requirement.
- `@hyperframes/producer` and the `hyperframes` browser-management CLI are pinned to `0.10.18`.
- The macOS workflow runs on `macos-26` with Node.js `24.23.0`, installs the exact pinned Headless Shell using `hyperframes browser ensure`, verifies its executable, and copies the complete executable directory into `build/hyperframes-browser`.
- Electron Builder places that directory in `Contents/Resources/hyperframes-browser`, outside `app.asar`.
- On packaged launch, AMMI sets `PRODUCER_HEADLESS_SHELL_PATH` to that bundled executable before the Producer is dynamically loaded.

Sources:
- Electron release table: https://releases.electronjs.org/
- HyperFrames Producer requirements and browser override: https://github.com/heygen-com/hyperframes/tree/main/packages/producer
- HyperFrames browser installation: https://hyper-frames.com/install

## Product constraints

- Keep the existing AMMI Electron interface and current import/settings/progress workflow.
- Do not add Remotion.
- Keep media local; do not add accounts, cloud uploads, telemetry, or subscriptions.
- Keep the existing FFmpeg audio behavior: ordered voice clips, music sequence/overlay, voice-priority ducking, fades, limiter, AAC output.
- Keep the current FFmpeg export path as the fallback until the HyperFrames path passes acceptance tests.

## Target architecture

1. AMMI renderer: unchanged UI; it sends the same export options through the narrow preload API.
2. AMMI main process: validates inputs, creates a temporary HyperFrames project, copies/converts still images into that project, generates a deterministic HTML composition, and invokes the HyperFrames Producer API.
3. HyperFrames: renders the visual timeline (scene timing, camera motion, transitions, titles/effects) to a silent intermediate video.
4. FFmpeg: retains responsibility for audio concatenation/mixing, music ducking, fades, AAC encoding, and final MP4 muxing. Prefer stream-copying the already-rendered video when the produced codecs/container permit it.
5. Cleanup: temporary project, intermediate video, and audio files are removed on success, cancellation, and failure.

## Compatibility and packaging gates

- Electron 35 / Node 22.14 was below the Producer minimum. Electron 45.6.1 / Node 24.23.0 now resolves the embedded-runtime compatibility blocker.
- The build workflow downloads the browser only during CI; the user does not need Node, Chrome, or a manual browser installation.
- The pinned browser is copied as a complete directory because Chrome needs adjacent runtime resources such as locales.
- At runtime, the packaged executable path is supplied through the documented `PRODUCER_HEADLESS_SHELL_PATH` environment variable.
- The Producer package is a production dependency; the CLI is a build-time development dependency.
- The CI check currently verifies dependency import and browser packaging. A real HTML-to-video render smoke test and a packaged-app browser launch test remain required before enabling HyperFrames export.

## Implementation sequence

1. [x] Upgrade Electron's embedded Node runtime and pin Producer/CLI versions.
2. [x] Download and bundle the matching Headless Shell in the macOS build.
3. [x] Configure the packaged app to point HyperFrames at the bundled browser.
4. [ ] Add a tiny real Producer render smoke test in CI.
5. [ ] Add a separate HyperFrames visual-render function behind an internal feature switch; leave the current FFmpeg image-render function intact.
6. [ ] Preserve the current IPC contract and progress reporting; map Producer progress to AMMI's existing progress events.
7. [ ] Render visuals silently, then run the existing FFmpeg audio graph and final mux.
8. [ ] Add regression fixtures for multiple distinct photos, 16:9 and 9:16, Unicode/spaced paths, no-audio, voice-only, music-only, and voice + music.
9. [ ] Enable HyperFrames by default only after a real packaged-app export passes acceptance testing. Keep a fallback until then.

## Important status

This commit establishes the runtime and browser packaging foundation. It does **not** yet switch AMMI's export renderer to HyperFrames. The existing FFmpeg export implementation remains the active path and has not been rewritten here.
