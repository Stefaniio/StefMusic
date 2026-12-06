# Memory optimization notes

Test library: 405 local audio files on Windows.

All numbers below are the sum of `PrivateMemorySize64` for the
`StefMusic.exe` process tree, including its WebView2 child processes.
They are not Task Manager "shared working set" numbers.

## GPU acceleration switch

The setting **GPU 加速 / GPU acceleration** is enabled by default.
Changing it requires restarting StefMusic because WebView2 reads the
Chromium switch when its browser process starts.

- **On (default):** smoother CSS animation, higher WebView2 GPU-process
  memory. On an integrated GPU this can appear as system process memory;
  a dedicated GPU will use VRAM instead.
- **Off:** `--disable-gpu`; lower WebView2 GPU-process memory, but some
  animation and blur effects may be less smooth.

Measured on the 405-track test library:

| State | GPU acceleration on | GPU acceleration off |
|---|---:|---:|
| Main window, library loaded | **~340 MB** | **~175 MB** |
| Large list / cabinet | ~350–435 MB | **~200–260 MB** |

The exact figures depend on the WebView2 version and whether GPU memory
is reported as shared system memory.

## Other changes

1. **Cover thumbnails**
   - `stefmedia` image URLs accept `w=<px>`.
   - Rust generates and caches 96/192/256/384 px JPEG thumbnails.
   - Cabinet/list covers use 192 px; now playing uses 384 px; fullscreen
     collage uses 512 px.
   - Thumbnail cache currently has 263 files / 1.2 MB for the test library.

2. **Lazy cover loading**
   - Cabinet and playlist covers use an IntersectionObserver, with a
     viewport root margin of 320 px.
   - Off-screen covers are not decoded until they approach the viewport.
   - Closing the cabinet/list removes image `src` and DOM nodes and
     unobserves them.

3. **Lazy local lyrics**
   - `scan_library` no longer reads every `.lrc` or embedded lyrics
     while scanning.
   - The current track's local lyrics are read only when it is played,
     through the new `track_lyrics` command.

4. **Search result cap**
   - The search index still covers the whole cabinet library.
   - At most 250 results are rendered initially; "Show more" adds another
     250. This prevents thousands of result rows from being attached at once.

5. **Image/DOM cleanup**
   - Search results are cleared when the search panel closes.
   - Cabinet and playlist images are unobserved and cleared when those
     views close.
   - The background fullscreen collage is limited to 24 covers.

6. **Animations**
   - Record rotation now remains active in all views, per user request.
   - The previous "memory saver" animation pause was removed; animation
     was not a meaningful memory cost compared with GPU compositing.
