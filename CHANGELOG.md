# Changelog

## 0.1.2 - 2026-12-29

Album-ordered playback queue and library robustness pass.

- Library scanning now orders tracks album-first (album -> disc -> track), so
  albums stored in one folder no longer interleave during non-shuffle playback,
  and the album play modes (next album / repeat album / stop) work as intended.
- Track IDs now come from a tag fingerprint (title / artist / album / duration)
  instead of the file path, so renaming or moving a file no longer loses cover
  cache, favourites or play statistics. Files without tags still fall back to
  the path hash.
- M4A (MP4) demuxing enabled via symphonia `isomp4` + `alac`; OGG container and
  PCM decoding also enabled. Opus removed from scanned extensions because
  symphonia 0.5 ships no Opus decoder (it used to be scanned but never played).
- Rust unit tests for album ordering and ID generation; CI now runs `cargo test`
  and `cargo clippy`, plus a dependency-free frontend test.
- Added a Linux build workflow (deb + AppImage).

## 0.1.1 - 2026-12-28

Windows media-key integration and cover improvements.

- System media transport controls (SMTC): transport buttons, metadata and
  timeline are reported to the Windows media UI, and media keys drive playback.
- Automatic online cover fetch on playback; embedded covers are never
  overwritten, and the cover source follows the lyric source priority.
- New icon set: matte silver chassis redraw, supplied from 16 to 256 px with
  each size rendered independently.

## 0.1.0 - 2026-12-06

Initial public source snapshot.

- Tauri v2 desktop shell and native Rust audio playback.
- Local library scanning, multi-folder support and demo fallback library.
- Turntable UI, vinyl colours, album cabinet, playlist and fullscreen modes.
- Global search, favourites, statistics, lyric view and online lyric sources.
- Chinese / English UI.
- Dark, white, walnut and silver skins.
- Cover thumbnails, lazy loading, lazy local lyrics and search result limiting.
- Optional GPU acceleration setting and remembered window size.
- Windows per-machine NSIS installer and portable ZIP release artifacts.
