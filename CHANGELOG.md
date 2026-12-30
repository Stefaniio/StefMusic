# Changelog

## 0.1.3 - 2026-12-30

Cabinet-aware album advance, plus a one-track / list repeat choice.

- New "Album advance" setting (`stef.albumScope`): `cabinet` walks the albums of
  the current cabinet in shelf order and wraps back to the cabinet's first album
  without ever crossing into another cabinet; `cabinetNext` chains cabinets (last
  cabinet wraps to the first); `library` keeps the previous global album order.
  Empty albums, such as "Favorites" with nothing liked yet, are skipped instead of
  stalling playback at the head of a cabinet.
- The silver repeat switch keeps its single job (repeat on / off). The repeat
  arrow beside it is now clickable and switches between one-track repeat and list
  repeat (repeat the current album), with a `1` badge for one-track repeat; it
  never changes the switch state. `stef.repeatMode` is persisted, and the choice
  is mirrored by the U / C / P buttons of the playlist view (C = repeat on + list).
- `S.repeat` used to mean both "repeat enabled" and "repeat one track"; the two
  are now separate, so turning list repeat on no longer restarts the same track.
  `stef.albumMode` is persisted as well.
- The decision logic lives in `app/src/queue.js` as a pure function, covered by
  `app/tests/queue.test.mjs`.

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
