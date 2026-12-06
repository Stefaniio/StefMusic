# Privacy

StefMusic is local-first. It does not include telemetry, analytics or an account
system.

## Local data

Depending on the build, data is stored in one of these locations:

- Portable build: next to `StefMusic.exe`
- Installed build: `%LOCALAPPDATA%\StefMusic`

This includes:

- `settings.json` (music folders, skin, volume, GPU preference, window size)
- `cover-cache/` and its thumbnail cache
- `webview-data/` (WebView2 profile data)
- Browser local storage used for favourites, playlists, statistics, language and
  interface preferences

Music files themselves are never copied into the app directory. The app only
stores their paths and metadata.

## Online lyrics

Online lyrics are optional. When enabled, the current track title and artist
may be sent to one of these services:

- LRCLIB (`lrclib.net`)
- lyrics.ovh (`api.lyrics.ovh`)
- vkeys (`api.vkeys.cn`), for NetEase/QQ Music lyric lookup
- a custom lyric source URL configured by the user

If online lyrics are disabled, the app only reads local `.lrc` files and
embedded lyrics.

## External links

The Support page links to GitHub. Opening a link uses the system browser. The
app does not run a web server or expose your library to the network.

## Deletion

To remove local app data, close StefMusic and delete the relevant
`%LOCALAPPDATA%\StefMusic` or portable data directory. Uninstalling the
application does not automatically delete user data.

## Contact

For privacy questions, open an issue on the project repository.
