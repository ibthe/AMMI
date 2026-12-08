# HyperFrames integration plan

## Baseline

- Base branch: `main`
- Baseline commit: `ec1c151de0876a08b9ada47cea777a74d53317ba`
- Baseline macOS build: GitHub Actions run 42, completed successfully.
- Integration branch: `hyperframes-integration`

The successful CI build proves that the app packages; it does not prove a real export with the user's 10-photo / 2-voice / 1-music media set. That export still needs a manual acceptance test.

## Product constraints

- Keep the existing AMMI Electron interface and current import/settings/progress workflow.
- Do not add Remotion.
- Keep media local; do not add accounts, cloud uploads, telemetry, or subscriptions.
- Keep the existing FFmpeg audio behavior: ordered voice clips, music sequence/overlay, voice-priority ducking, fades, limiter, AAC output.
- Keep the existing FFmpeg path as a fallback until the HyperFrames path passes acceptance tests.

## Target architecture

1. AMMI renderer: unchanged UI; it sends the same export options through the narrow preload API.
2. AMMI main process: validates inputs, creates a temporary HyperFrames project, copies/converts still images into that project, generates a deterministic HTML composition, and invokes the HyperFrames Producer API.
3. HyperFrames: renders the visual timeline (scene timing, camera motion, transitions, titles/effects) to a silent intermediate video.
4. FFmpeg: retains responsibility for audio concatenation/mixing, music ducking, fades, AAC encoding, and final MP4 muxing. Prefer stream-copying the already-rendered video when muxing if the produced codecs/container permit it.
5. Cleanup: temporary project, intermediate video, and audio files are removed on success, cancellation, and failure.

## Compatibility and packaging gates

- Current AMMI uses Electron 35, whose embedded Node.js is 22.14.0. Current HyperFrames packages require Node.js >= 22.19. The embedded runtime is therefore below the documented minimum.
- Before using HyperFrames in the app process, upgrade Electron to a release whose embedded Node meets the requirement, or bundle and invoke a separately managed Node runtime. Do not assume the GitHub Actions Node 22 runtime solves the packaged-app runtime.
- HyperFrames requires its pinned `chrome-headless-shell` browser. The browser binary must be bundled with the app or installed/located in a deterministic supported way; do not require the end user to install Chrome, Node, or FFmpeg manually.
- Pin HyperFrames package versions. Do not use an unpinned `npx hyperframes` at runtime.
- Verify the packaged app can locate the bundled HyperFrames browser and FFmpeg on macOS 26+ Apple Silicon.

## Implementation sequence

1. Prove the pinned Producer + browser can render a tiny local HTML composition in CI and in a packaged macOS app.
2. Add a separate HyperFrames visual-render function behind an internal feature switch; leave the current FFmpeg image-render function intact.
3. Preserve the current IPC contract and progress reporting; map Producer progress to AMMI's existing progress events.
4. Render visuals silently, then run the existing FFmpeg audio graph and final mux.
5. Add regression fixtures/checks for multiple distinct photos, 16:9 and 9:16, Unicode/spaced paths, no-audio, voice-only, music-only, and voice + music.
6. Enable HyperFrames by default only after a real packaged-app export passes acceptance testing. Keep a fallback until then.

## Non-goals

- Do not replace the AMMI UI with HyperFrames Studio.
- Do not add Remotion.
- Do not move user media to a cloud service.
- Do not remove the current FFmpeg export path during the PoC.
