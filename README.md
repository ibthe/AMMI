# AMMI — AutoMontage for macOS

AMMI is a simple, local-first photo-to-video montage app. The first target is Apple Silicon Macs (M1 and newer), macOS 26 and newer.

## Features
- Import multiple photos, including JPEG XL
- JPEG XL photos are automatically converted to temporary PNG copies by macOS during export; originals are never modified
- Add one or more voice recordings; recordings play in the selected order
- Add one or more music files; play them sequentially or layer them simultaneously
- Mix voice and music into one soundtrack, with the music lowered under the voice
- Choose YouTube 16:9 or Shorts 9:16
- Set seconds per photo
- Show live export progress: percentage, processed video duration, encoding speed, elapsed time, and estimated time remaining
- Export MP4 (H.264/AAC) using FFmpeg

All media is processed locally. No account or subscription is required.

## Development
```bash
npm install
npm start
```

FFmpeg is detected from the app bundle or common Homebrew locations. Install it with `brew install ffmpeg` for local development.

JPEG XL decoding uses the macOS image conversion utility and does not require a separate FFmpeg build with JPEG XL support.
