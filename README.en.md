**English** | [中文](README.md)

# StefMusic

StefMusic is a **local-first** desktop music player whose interface is a stylized vinyl turntable: a platter, a tonearm, a dot-matrix display, and a fan-shaped lyrics view. It is built on Tauri v2, a lightweight Rust audio engine, and a zero-build HTML/CSS/ES-modules frontend. The interface is primarily in Chinese, with a built-in Chinese/English toggle.

This project is a modified fork of the open-source project [Stefaniio/StefMusic](https://github.com/Stefaniio/StefMusic) — a **personal improved edition**. The turntable, the player skeleton, and all the interface details come from the original author and the upstream contributors, to whom we extend our thanks. The upstream project is licensed under MIT, with copyright held by the original author.

**This branch provides no binary downloads** — no installers, no portable builds, and no Release assets. It exists solely as the author's personal build, distributed as source only. To use it on your machine, compile it yourself as described in "Building from source" below.

## App icon

The icon was remastered in this branch: a matte silver-grey metal finish, showing a vinyl turntable — a black glossy record, a plain red center label with no text, a chrome tonearm, a black spindle at the upper right, and a speaker-grille dot matrix at the lower left. The master artwork is 1024×1024 with a fully transparent background and a subject that fills the canvas.

| 256 px | 128 px | 32 px |
| --- | --- | --- |
|  |  |  |

Each size is rendered independently, with details simplified on smaller sizes, avoiding the blur that comes from scaling a large image down directly. On Windows, the 7 frames of `src-tauri/icons/icon.ico` are used (16 / 24 / 32 / 48 / 64 / 128 / 256).

## Changes in this branch relative to upstream

- **Lyrics fix**: inline timestamp tags in word-by-word (karaoke) lyrics used to be rendered as body text; parsing now strips them uniformly and merges the per-character lines into whole lines, compatible with both `[mm:ss.xxx]` and `[mm:ss:xx]` formats.
- **Windows system media controls**: SMTC integration. The system volume popup, the taskbar thumbnail transport bar, and keyboard media keys can all control playback, and show title, artist, album, cover, and playback progress.
- **Automatic cover fill during playback**: when a track has no cover, one is fetched from the current lyrics source (Chinese sources first) and cached locally; **existing embedded covers are never overwritten**.
- **Album-ordered playback**: after the library loads, tracks are grouped by album and sorted within each album by disc number and track number. With shuffle off, multiple albums in the same folder no longer alternate, and the "next album / loop this album / stop after this album" modes work as intended.
- **Cabinet-ordered advance**: a new "Album advance" setting in Preferences. Same cabinet only walks the albums of the current cabinet in order and wraps back to its first album without leaking into other cabinets; Cabinet by cabinet chains one cabinet into the next and wraps from the last cabinet back to the first; Whole library keeps the previous global order. Empty albums (e.g. Favorites with nothing liked yet) are skipped.
- **One-track / list repeat**: the silver switch still only turns repeat on and off; the repeat arrow next to it is now clickable and switches between **one track** and **list** (repeat the current album), with a small `1` badge shown for one-track repeat. The choice stays in sync with the U / C / P buttons of the playlist view (C means "repeat on + list"), and `stef.repeat` / `stef.repeatMode` / `stef.albumMode` are persisted.
- **Remastered app icon**: brushed silver metal look, transparent background, subject filling the canvas — see above.
- **Windows build workflow**: `.github/workflows/windows.yml` produces an NSIS installer using the official Tauri CLI, with no local Rust or Visual Studio toolchain required.
- **No more on-disk media-control log**: early SMTC builds wrote a `smtc.log` diagnostic file; this has been removed.

## Interface preview

| Album cabinet | Playlist |
| --- | --- |
|  |  |

## Features

- Turntable-style playback: vinyl palette, tonearm, dot-matrix display, and a fan-shaped lyrics view.
- Local library scanning with support for multiple music folders.
- Album cabinet: drag-and-drop organization, sorting, renaming, deletion, multi-select, and a dedicated organize mode.
- Playlist view: keyboard navigation, album art, and a blurred album background.
- Global search: search across cabinet tracks, with keyboard navigation.
- Favorites, play statistics, last-played state persistence, and user data import/export.
- Built-in skins: dark, white, walnut, silver.
- Chinese / English interface toggle.
- Optional online lyrics, sourced from LRCLIB, lyrics.ovh, and vkeys.
- Optional GPU acceleration setting: GPU compositing on integrated graphics can consume a noticeable amount of shared memory; turning it off reduces usage.
- The window size is remembered after the app closes.

## Supported audio formats

Library scanning currently recognizes these extensions:

`mp3  flac  wav  ogg  m4a  aac  opus`

Actual decoding support is narrower:

| Format | Status |
| --- | --- |
| MP3 | Supported |
| FLAC | Supported |
| WAV / PCM / ADPCM | Common files supported |
| OGG Vorbis | Supported |
| AAC (ADTS `.aac`) | Supported |
| M4A | Scanned only; the MP4 demuxer is not currently enabled |
| Opus | Scanned only; no built-in Opus decoder |

Rare codecs inside WAV / OGG containers may fail to play. A file that shows up in the library but won't play is a known limitation, not an interface bug.

## Building from source

### Prerequisites

- Windows 10/11
- Rust stable, MSVC toolchain
- Visual Studio Build Tools / C++ workload
- Node.js 18+ and pnpm
- WebView2 runtime

### Browser preview

`node serve.mjs --port 4310`

Open `http://127.0.0.1:4310`. Add `?nofx` to disable animations, or `?skin=dark|white|walnut|silver` to preview a skin.

### Desktop development

`pnpm dlx @tauri-apps/cli@2 dev`

### Windows installer

`pnpm dlx @tauri-apps/cli@2 build --bundles nsis`

The installer is output to:

`src-tauri/target/release/bundle/nsis/`

The NSIS configuration uses `installMode: "perMachine"`, so installation requires administrator authorization (UAC).

### macOS build

A macOS build must be done on a Mac or a macOS GitHub Actions runner, producing a universal Intel + Apple Silicon DMG:

`npx --yes @tauri-apps/cli@2 build --bundles dmg --target universal-apple-darwin`

The repository includes a macOS build workflow (`.github/workflows/macos.yml`), which can be triggered manually from the Actions page and uploads the `.dmg` as an artifact.

### Linux build

A Linux build is best done on Linux (or an Ubuntu GitHub Actions runner). Install the WebKitGTK, libappindicator, librsvg, patchelf, and ALSA development packages first, then:

`npx --yes @tauri-apps/cli@2 build --bundles deb,appimage`

Linux packaging is less thoroughly verified than Windows and macOS. Builds you produce yourself have **no code signing by default**, and Windows may show a SmartScreen prompt on first run.

## Where data is stored

When the install directory is read-only for a regular user, runtime data is stored in:

`%LOCALAPPDATA%\StefMusic`

On macOS it lives in `~/Library/Application Support/StefMusic`; on Linux it lives in `$XDG_DATA_HOME/StefMusic` or `~/.local/share/StefMusic`.

## Privacy

StefMusic has no telemetry and never uploads your music files anywhere. By default, library paths, favorites, statistics, and preferences all stay on your own computer.

The optional online lyrics feature sends the current track's title and artist to the lyrics provider you choose; see [PRIVACY.md](PRIVACY.md) for details.

## Known limitations

- M4A demuxing and Opus decoding are not yet complete, so those files are scanned into the library but may not play.
- Linux support is unverified, and the repository currently publishes no tested Linux build.
- System tray minimization is still experimental on Windows 11: the new tray icon may be placed in the taskbar's hidden-icon area (`^`) rather than the visible tray area.
- The app is a single-window Tauri app, and `main.js` is on the large side; further refactoring is welcome.
- This is an early `0.1.1` version, not a stable 1.x release.
- This branch provides no binaries, and therefore has no code-signing process.

## Acknowledgements

- The upstream project [Stefaniio/StefMusic](https://github.com/Stefaniio/StefMusic) and its author and contributors; everything in this project is built on their work.
- Tauri, Symphonia, rodio, lofty, image, rfd, and the Rust ecosystem.
- Demo audio and covers are generated by the scripts under `tools/`.

## License

MIT, see [LICENSE](LICENSE). This project retains the upstream original copyright notice.

Third-party dependency notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).