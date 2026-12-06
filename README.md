# AMMI — AutoMontage for macOS

AMMI is a simple, local-first photo-to-video montage app. The first target is Apple Silicon Macs (M1 and newer).

## First MVP
- Import multiple photos
- Add one audio track (optional)
- Choose YouTube 16:9 or Shorts 9:16
- Set seconds per photo
- Export MP4 (H.264/AAC) using FFmpeg

All media is processed locally. No account or subscription is required.

## Development
```bash
npm install
npm start
```

FFmpeg is detected from the app bundle or common Homebrew locations. Install it with `brew install ffmpeg` for local development.

## Status
Early MVP scaffold. Build artifacts are produced by GitHub Actions after the workflow is added.
