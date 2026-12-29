//! StefMusic 桌面外壳：曲库扫描、标签/封面读取、窗口控制、设置读写。
//!
//! 设计原则：一次文件读取拿到全部元信息（标签、时长、歌词、封面），
//! 扫描放到阻塞线程池，避免大曲库把主线程和内存一起拖死。

mod audio;
mod eqsource;
mod media;
mod scratch;
mod smtc;
mod symsource;

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::tag::{Accessor, ItemKey};
use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WebviewWindow};

/// symphonia 能解的常见格式。列在这里的就一定解得开，杜绝"扫进库却点了不出声"。
/// wma 无解码器；opus 在 symphonia 0.5 里没有对应解码器（见 Cargo.toml），
/// 一并排除，等接入解码器后再放回。
const AUDIO_EXT: [&str; 6] = ["mp3", "flac", "wav", "ogg", "m4a", "aac"];

#[derive(Serialize, Clone)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub track_no: Option<u32>,
    pub disc_no: Option<u32>,
    pub cover: Option<String>,
    pub src: String,
    pub path: String,
    pub duration: Option<f64>,
    pub lyrics: Option<String>,
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Settings {
    pub music_dir: Option<String>,
    #[serde(default)]
    pub music_dirs: Vec<String>,
    pub signature: Option<String>,
    pub skin: Option<String>,
    pub volume: Option<f64>,
    #[serde(default)]
    pub gpu_accel: Option<bool>,
    #[serde(default)]
    pub window_size: Option<Vec<f64>>,
    /// 用户自定义的封面缓存目录；为空时用默认位置（安装目录优先）。
    #[serde(default)]
    pub cover_cache_dir: Option<String>,
}

fn is_audio(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXT.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn walk(dir: &Path, out: &mut Vec<PathBuf>, depth: u32) {
    if depth > 8 || out.len() >= 20000 {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    for entry in rd.flatten() {
        let p = entry.path();
        if p.is_dir() {
            walk(&p, out, depth + 1);
        } else if is_audio(&p) {
            out.push(p);
        }
    }
}

/// "01 - Artist - Title" / "Artist - Title" 这类常见文件名兜底。
fn fallback_meta(path: &Path) -> (String, String, String) {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Unknown")
        .trim()
        .to_string();
    let cleaned = {
        let mut s = stem;
        if let Some(idx) = s.find(['-', '.', '_']) {
            let head = &s[..idx];
            if !head.trim().is_empty() && head.trim().chars().all(|c| c.is_ascii_digit()) {
                s = s[idx + 1..].trim().to_string();
            }
        }
        s
    };
    match cleaned.split_once(" - ") {
        Some((artist, title)) => (
            title.trim().to_string(),
            artist.trim().to_string(),
            "未知专辑".to_string(),
        ),
        None => (
            cleaned,
            "未知艺术家".to_string(),
            "未知专辑".to_string(),
        ),
    }
}

/// 字符串 FNV-1a 哈希，输出 16 位十六进制，可安全用作文件名。
fn fnv1a(s: &str) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

fn hash_str(s: &str) -> String {
    format!("{:016x}", fnv1a(s))
}

/// 曲目标识：标签齐全时用"标题｜艺人｜专辑｜时长"指纹，文件改名或挪库后 ID 不变，
/// 封面缓存 / 收藏 / 播放记录都不会因此失联；只有完全读不到标签时才退回路径哈希。
fn make_id(
    title: &str,
    artist: &str,
    album: &str,
    duration: Option<f64>,
    has_tags: bool,
    path: &Path,
) -> String {
    if has_tags {
        let ms = duration.map(|d| (d * 1000.0).round() as i64).unwrap_or(-1);
        // 用不可见的 0x01 分隔，避免"标题+艺人"这种拼接产生歧义。
        hash_str(&format!("{title}\u{1}{artist}\u{1}{album}\u{1}{ms}"))
    } else {
        hash_str(&path.to_string_lossy())
    }
}

/// 绿色版：配置与封面缓存都放在 exe 旁边（AppData 在某些权限策略下不可写）。
fn exe_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .unwrap_or_else(std::env::temp_dir)
}

/// Installed builds live under Program Files (read-only for normal users),
/// while portable builds can keep their data next to the exe. Windows keeps
/// that portable behavior; macOS and Linux use the platform data directory
/// because their executable locations are normally read-only.
fn writable_data_dir() -> PathBuf {
    let dir = platform_data_dir();
    let _ = fs::create_dir_all(&dir);
    dir
}

#[cfg(target_os = "windows")]
fn platform_data_dir() -> PathBuf {
    let exe = exe_dir();
    if fs::write(exe.join(".stef-write-test"), b"1").is_ok() {
        let _ = fs::remove_file(exe.join(".stef-write-test"));
        return exe;
    }
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("StefMusic")
}

#[cfg(target_os = "macos")]
fn platform_data_dir() -> PathBuf {
    let base = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("Library")
        .join("Application Support")
        .join("StefMusic")
}

#[cfg(all(unix, not(target_os = "macos")))]
fn platform_data_dir() -> PathBuf {
    if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
        if !xdg.is_empty() {
            return PathBuf::from(xdg).join("StefMusic");
        }
    }
    let base = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join(".local").join("share").join("StefMusic")
}

/// 生效的封面缓存目录。启动与保存设置时刷新；解析一次后缓存，避免每次都要探测。
static COVER_DIR: Mutex<Option<PathBuf>> = Mutex::new(None);

/// 默认封面缓存目录：优先放在软件安装目录（exe 同级）的 cover-cache，
/// 安装目录不可写时（例如装在 Program Files 且安装时未授权）退回用户数据目录。
fn default_cover_cache_dir() -> PathBuf {
    let candidate = exe_dir().join("cover-cache");
    if fs::create_dir_all(&candidate).is_ok()
        && fs::write(candidate.join(".stef-cache-probe"), b"1").is_ok()
    {
        let _ = fs::remove_file(candidate.join(".stef-cache-probe"));
        return candidate;
    }
    writable_data_dir().join("cover-cache")
}

/// 设置变化后刷新生效目录：overridden 非空时用用户指定文件夹，否则回到默认规则。
fn refresh_cover_dir(overridden: Option<&str>) {
    let dir = overridden
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_cover_cache_dir);
    if let Ok(mut guard) = COVER_DIR.lock() {
        *guard = Some(dir);
    }
}

fn cover_cache_dir() -> PathBuf {
    let dir = COVER_DIR
        .lock()
        .ok()
        .and_then(|g| g.clone())
        .unwrap_or_else(default_cover_cache_dir);
    let _ = fs::create_dir_all(&dir);
    dir
}

fn settings_path() -> PathBuf {
    let dir = writable_data_dir();
    let _ = fs::create_dir_all(&dir);
    dir.join("settings.json")
}

/// 内嵌封面写一份到缓存；没有内嵌就找同目录 cover/folder/front/album。
fn cover_for(path: &Path, tagged: Option<&lofty::file::TaggedFile>, id: &str) -> Option<String> {
    let out = cover_cache_dir().join(format!("{id}.img"));
    if out.exists() {
        return Some(out.to_string_lossy().into_owned());
    }

    if let Some(tag) = tagged.and_then(|t| t.primary_tag().or_else(|| t.first_tag())) {
        if let Some(pic) = tag.pictures().first() {
            // 只取第一张，且不把它 clone 出来 —— 大封面 clone 会瞬间翻倍内存。
            if fs::write(&out, pic.data()).is_ok() {
                return Some(out.to_string_lossy().into_owned());
            }
        }
    }

    let dir = path.parent()?;
    for name in ["cover", "folder", "front", "album"] {
        for ext in ["jpg", "jpeg", "png", "webp"] {
            let candidate = dir.join(format!("{name}.{ext}"));
            if candidate.exists() {
                return Some(candidate.to_string_lossy().into_owned());
            }
        }
    }
    None
}

/// 同名 .lrc 优先，其次内嵌歌词。返回值必须像 LRC（含 '['）才算数。
fn lrc_for(path: &Path) -> Option<String> {
    let stem = path.file_stem()?.to_string_lossy();
    let dir = path.parent()?;
    for ext in ["lrc", "LRC", "Lrc"] {
        if let Ok(txt) = fs::read_to_string(dir.join(format!("{stem}.{ext}"))) {
            if txt.contains('[') {
                return Some(txt);
            }
        }
    }
    None
}

fn scan_one(path: &Path) -> Track {
    let (fb_title, fb_artist, fb_album) = fallback_meta(path);
    let mut title = fb_title.clone();
    let mut artist = fb_artist.clone();
    let mut album = fb_album.clone();
    let mut duration = None;
    let mut track_no = None;
    let mut disc_no = None;

    let tagged = lofty::read_from_path(path).ok();
    if let Some(tagged) = tagged.as_ref() {
        let secs = tagged.properties().duration().as_secs_f64();
        if secs > 0.0 {
            duration = Some(secs);
        }

        if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
            if let Some(v) = tag.title() {
                if !v.trim().is_empty() {
                    title = v.to_string();
                }
            }
            if let Some(v) = tag.artist() {
                if !v.trim().is_empty() {
                    artist = v.to_string();
                }
            }
            if let Some(v) = tag.album() {
                if !v.trim().is_empty() {
                    album = v.to_string();
                }
            }
            // Embedded disc/track numbers: used to restore the album's natural
            // running order instead of relying on filename scan order.
            track_no = tag.track();
            disc_no = tag.disk();
        }
    }

    // 读到过标签才算"有标签"，此时 id 走标签指纹；否则退回路径哈希。
    let has_tags = title != fb_title || artist != fb_artist || album != fb_album;
    let id = make_id(&title, &artist, &album, duration, has_tags, path);

    let cover = cover_for(path, tagged.as_ref(), &id);

    Track {
        id,
        title,
        artist,
        album,
        track_no,
        disc_no,
        cover,
        src: path.to_string_lossy().into_owned(),
        path: path.to_string_lossy().into_owned(),
        duration,
        // Lyrics are loaded on demand; loading them for the whole library at
        // startup is a large avoidable memory cost.
        lyrics: None,
    }
}

/// 单张网络封面的体积上限：超过基本是把整页或错误文件读进来了。
const MAX_COVER_BYTES: u64 = 16 * 1024 * 1024;

/// 下载在线封面并缓存成 cover-cache/{id}.img。
/// 已有缓存直接复用；只接受图片字节，避免把错误页当成封面写进去。
#[tauri::command]
async fn fetch_cover(id: String, url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || fetch_cover_blocking(id, url))
        .await
        .map_err(|e| format!("task failed: {e}"))?
}

/// 真正的下载逻辑。网络 I/O 放到阻塞线程池里跑，别占着主线程让播放卡顿。
fn fetch_cover_blocking(id: String, url: String) -> Result<String, String> {
    let id = id.trim();
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err("invalid id".into());
    }
    let url = url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("invalid url".into());
    }

    let out = cover_cache_dir().join(format!("{id}.img"));
    if out.exists() {
        return Ok(out.to_string_lossy().into_owned());
    }

    let resp = ureq::get(url)
        .set("User-Agent", "Mozilla/5.0 (compatible; StefMusic)")
        .set("Accept", "image/*")
        .call()
        .map_err(|e| format!("request failed: {e}"))?;
    if resp.status() != 200 {
        return Err(format!("http {}", resp.status()));
    }

    let mut buf = Vec::new();
    resp.into_reader()
        .take(MAX_COVER_BYTES)
        .read_to_end(&mut buf)
        .map_err(|e| format!("read failed: {e}"))?;
    if buf.len() < 1024 {
        return Err("cover too small".into());
    }
    let is_image = buf.starts_with(&[0x89, b'P', b'N', b'G'])
        || buf.starts_with(&[0xFF, 0xD8])
        || (buf.len() > 12 && &buf[0..4] == b"RIFF" && &buf[8..12] == b"WEBP")
        || buf.starts_with(b"GIF8")
        || buf.starts_with(b"BM");
    if !is_image {
        return Err("not an image".into());
    }

    fs::write(&out, &buf).map_err(|e| format!("write failed: {e}"))?;
    Ok(out.to_string_lossy().into_owned())
}

/// 专辑分组键：专辑名缺失（"未知专辑"）时退回歌名，与前端专辑视图的分组口径一致。
fn album_key(t: &Track) -> String {
    let album = t.album.trim();
    if album.is_empty() || album == "未知专辑" {
        t.title.clone()
    } else {
        album.to_string()
    }
}

/// 把曲库按专辑聚拢：专辑之间保持"在文件顺序里首次出现"的先后，
/// 专辑内部按碟号 → 音轨号 → 路径排序。
/// 这样"播完一张专辑接下一张"才成立，界面上的 U / C / P 三档专辑播放模式也随之生效。
fn album_sort(tracks: Vec<Track>) -> Vec<Track> {
    use std::collections::HashMap;

    let mut keyed: Vec<(String, Track)> = tracks
        .into_iter()
        .map(|t| (album_key(&t), t))
        .collect();

    let mut first_seen: HashMap<String, usize> = HashMap::new();
    for (i, (key, _)) in keyed.iter().enumerate() {
        first_seen.entry(key.clone()).or_insert(i);
    }

    keyed.sort_by(|a, b| {
        first_seen[&a.0]
            .cmp(&first_seen[&b.0])
            .then_with(|| a.1.disc_no.unwrap_or(1).cmp(&b.1.disc_no.unwrap_or(1)))
            .then_with(|| {
                a.1.track_no
                    .unwrap_or(u32::MAX)
                    .cmp(&b.1.track_no.unwrap_or(u32::MAX))
            })
            .then_with(|| a.1.path.cmp(&b.1.path))
    });

    keyed.into_iter().map(|(_, t)| t).collect()
}

fn scan_sync(dirs: &[String]) -> Result<Vec<Track>, String> {
    let mut files = Vec::new();
    for dir in dirs {
        let root = PathBuf::from(dir);
        if root.exists() {
            walk(&root, &mut files, 0);
        }
    }
    files.sort();
    files.dedup();
    let tracks: Vec<Track> = files.iter().map(|p| scan_one(p)).collect();
    Ok(album_sort(tracks))
}

#[tauri::command]
async fn scan_library(dirs: Vec<String>) -> Result<Vec<Track>, String> {
    tauri::async_runtime::spawn_blocking(move || scan_sync(&dirs))
        .await
        .map_err(|e| format!("扫描失败: {e}"))?
}

#[tauri::command]
async fn track_lyrics(path: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(path);
        if let Some(v) = lrc_for(&p) {
            return Some(v);
        }
        if let Ok(tagged) = lofty::read_from_path(&p) {
            if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
                if let Some(v) = tag.get_string(&ItemKey::Lyrics) {
                    if v.contains('[') {
                        return Some(v.to_string());
                    }
                }
            }
        }
        None
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
async fn pick_folder() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("选择音乐文件夹")
            .pick_folder()
    })
    .await
    .ok()?
    .map(|p| p.to_string_lossy().into_owned())
}

/// 让用户挑选封面缓存文件夹，用于覆盖默认位置。
#[tauri::command]
async fn pick_cover_dir() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("选择封面缓存文件夹")
            .pick_folder()
    })
    .await
    .ok()?
    .map(|p| p.to_string_lossy().into_owned())
}

/// 当前生效的封面缓存目录绝对路径，供设置界面显示。
#[tauri::command]
fn cover_cache_path() -> String {
    cover_cache_dir().to_string_lossy().into_owned()
}

/// 在系统文件管理器里打开封面缓存目录。
#[tauri::command]
fn open_cover_dir() -> Result<(), String> {
    let dir = cover_cache_dir();
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(dir.as_os_str())
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(dir.as_os_str())
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(dir.as_os_str())
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let url = url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("only http(s) links are allowed".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        let wide = |s: &str| -> Vec<u16> {
            std::ffi::OsStr::new(s)
                .encode_wide()
                .chain(Some(0))
                .collect()
        };
        let op = wide("open");
        let file = wide(url);
        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                op.as_ptr(),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1, // SW_SHOWNORMAL
            )
        };
        if (result as isize) <= 32 {
            return Err(format!("ShellExecuteW failed: {}", result as isize));
        }
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn load_settings() -> Settings {
    let settings: Settings = fs::read_to_string(settings_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    refresh_cover_dir(settings.cover_cache_dir.as_deref());
    settings
}

#[tauri::command]
fn save_settings(settings: Settings) {
    if let Ok(s) = serde_json::to_string_pretty(&settings) {
        let _ = fs::write(settings_path(), s);
    }
    refresh_cover_dir(settings.cover_cache_dir.as_deref());
}

/// Persist the logical window size (not physical pixels) so it survives
/// display scaling and monitor changes.
fn persist_window_size(size: tauri::PhysicalSize<u32>, scale: f64) {
    if size.width == 0 || size.height == 0 || !scale.is_finite() || scale <= 0.0 {
        return;
    }
    let w = size.width as f64 / scale;
    let h = size.height as f64 / scale;
    if w < 520.0 || h < 376.0 || w > 10000.0 || h > 10000.0 {
        return;
    }
    let mut settings = load_settings();
    settings.window_size = Some(vec![w, h]);
    save_settings(settings);
}

#[tauri::command]
async fn save_user_data(content: String, filename: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = rfd::FileDialog::new()
            .set_title("导出 StefMusic 用户数据")
            .set_file_name(&filename)
            .add_filter("JSON", &["json"])
            .save_file()?;
        std::fs::write(&path, content).ok()?;
        Some(path.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
fn win_min(win: WebviewWindow) {
    let _ = win.minimize();
}

#[tauri::command]
fn win_hide_to_tray(win: WebviewWindow) -> Result<(), String> {
    if !win.is_fullscreen().unwrap_or(false) {
        if let (Ok(size), Ok(scale)) = (win.inner_size(), win.scale_factor()) {
            persist_window_size(size, scale);
        }
    }
    let _ = win.hide();
    Ok(())
}

#[tauri::command]
fn win_close(win: WebviewWindow) {
    if !win.is_fullscreen().unwrap_or(false) {
        if let (Ok(size), Ok(scale)) = (win.inner_size(), win.scale_factor()) {
            persist_window_size(size, scale);
        }
    }
    let _ = win.close();
}

#[tauri::command]
fn win_drag(win: WebviewWindow) {
    let _ = win.start_dragging();
}

#[tauri::command]
fn win_set_topmost(win: WebviewWindow, on: bool) {
    let _ = win.set_always_on_top(on);
}

#[tauri::command]
fn win_set_fullscreen(win: WebviewWindow, on: bool) {
    FS_ACTIVE.store(on, Ordering::SeqCst);
    if win.set_fullscreen(on).is_err() {
        FS_ACTIVE.store(!on, Ordering::SeqCst);
    }
}

/* ---------------- 原生音频命令 ---------------- */
use std::sync::Arc;
use tauri::State;

type EngineState<'a> = State<'a, Arc<audio::AudioEngine>>;

#[derive(serde::Serialize)]
pub struct AudioStatus {
    pos: f64,
    dur: f64,
    playing: bool,
    loaded: bool,
}

#[tauri::command]
fn audio_play(engine: EngineState<'_>, path: String) -> Result<(), String> {
    engine.play(&path);
    Ok(())
}

#[tauri::command]
fn audio_pause(engine: EngineState<'_>) {
    engine.pause();
}

#[tauri::command]
fn audio_resume(engine: EngineState<'_>) {
    engine.resume();
}

#[tauri::command]
fn audio_stop(engine: EngineState<'_>) {
    engine.stop();
}

#[tauri::command]
fn audio_seek(engine: EngineState<'_>, t: f64) {
    engine.seek(t);
}

#[tauri::command]
fn audio_volume(engine: EngineState<'_>, v: f32) {
    engine.set_volume(v);
}

#[tauri::command]
fn audio_status(engine: EngineState<'_>) -> AudioStatus {
    let s = engine.status();
    AudioStatus {
        pos: s.pos,
        dur: s.dur,
        playing: s.playing,
        loaded: s.loaded,
    }
}

#[tauri::command]
fn audio_eq(engine: EngineState<'_>, gains: Vec<f32>) {
    let mut g = [0.0_f32; 8];
    for (i, v) in gains.iter().take(8).enumerate() {
        g[i] = *v;
    }
    engine.set_eq(g);
}

#[tauri::command]
fn audio_scratch(engine: EngineState<'_>, speed: f32) {
    engine.set_speed(speed.clamp(-4.0, 4.0));
}

/* ---------------- 系统媒体控制（Windows SMTC） ---------------- */
type SmtcState<'a> = State<'a, Arc<smtc::Smtc>>;

#[tauri::command]
fn smtc_meta(ctl: SmtcState<'_>, title: String, artist: String, album: String, cover: Option<String>) {
    ctl.set_meta(smtc::TrackMeta {
        title,
        artist,
        album,
        cover: cover.filter(|c| !c.is_empty()),
    });
}

#[tauri::command]
fn smtc_playing(ctl: SmtcState<'_>, playing: bool) {
    ctl.set_playing(playing);
}

#[tauri::command]
fn smtc_timeline(ctl: SmtcState<'_>, pos: f64, dur: f64) {
    ctl.set_timeline(pos, dur);
}


fn show_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn setup_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "tray-show", "显示 StefMusic", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "tray-quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let mut builder = TrayIconBuilder::with_id("stefmusic-tray")
        .tooltip("StefMusic")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray-show" => show_main_window(app),
            "tray-quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    // Decode the icon at compile time. A failed runtime decode would leave the
    // builder without an icon and Windows would silently create no visible
    // notification icon.
    builder = builder.icon(tauri::include_image!("icons/32x32.png"));
    let tray = builder.build(app)?;
    let _ = tray.set_visible(true);
    app.manage(tray);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let engine = audio::AudioEngine::new();

    tauri::Builder::default()
        .manage(Arc::new(engine))
        // 窗口只能等比缩放：拖动边缘时按 1200:868 修正另一条边
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Resized(size) = event {
                enforce_window_aspect(window, size.width, size.height);
            }
            if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                if !window.is_fullscreen().unwrap_or(false) {
                    if let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) {
                        persist_window_size(size, scale);
                    }
                }
            }
        })
        // 封面走自定义协议（需要 Range 与自定义缓存目录，asset 协议不够灵活）
        .register_asynchronous_uri_scheme_protocol("stefmedia", |_app, request, responder| {
            let uri = request.uri().to_string();
            let width = media::thumb_width_from_uri(&uri);
            let range = request
                .headers()
                .get("range")
                .and_then(|v| v.to_str().ok())
                .map(str::to_owned);
            std::thread::spawn(move || {
                let resp = match media::path_from_uri(&uri) {
                    Some(p) => {
                        if let Some(w) = width {
                            media::thumb_response(&p, w, &cover_cache_dir().join("thumbs"))
                        } else {
                            media::media_response(&p, range.as_deref())
                        }
                    }
                    None => tauri::http::Response::builder()
                        .status(400)
                        .header("Access-Control-Allow-Origin", "*")
                        .body(b"bad request".to_vec())
                        .unwrap(),
                };
                responder.respond(resp);
            });
        })
        .setup(|app| {
            init_window(app)?;
            // 系统媒体控制（SMTC）：仅 Windows 生效，其它平台是空实现。
            app.manage(Arc::new(smtc::Smtc::new(app.handle().clone())));
            // Build the tray from a background thread: the tray builder waits
            // for the main event loop, so doing it inline in setup can block
            // the window from ever being shown.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(700));
                let h = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    if let Err(e) = setup_tray(&h) {
                        eprintln!("[tray] {e}");
                    }
                });
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_library,
            track_lyrics,
            fetch_cover,
            pick_folder,
            pick_cover_dir,
            cover_cache_path,
            open_cover_dir,
            open_url,
            load_settings,
            save_settings,
            save_user_data,
            win_min,
            win_hide_to_tray,
            win_close,
            win_drag,
            win_set_topmost,
            win_set_fullscreen,
            audio_play,
            audio_pause,
            audio_resume,
            audio_stop,
            audio_seek,
            audio_volume,
            audio_status,
            audio_eq,
            audio_scratch,
            smtc_meta,
            smtc_playing,
            smtc_timeline
        ])
        .run(tauri::generate_context!())
        .expect("error while running StefMusic");
}

const WINDOW_ASPECT: f64 = 1200.0 / 868.0;
static LAST_WINDOW_SIZE: Mutex<Option<(u32, u32)>> = Mutex::new(None);
static FS_ACTIVE: AtomicBool = AtomicBool::new(false);

/// 只在用户拖拽窗口边缘时介入：按变化更大的一边驱动另一边，
/// 保持 1200:868 比例；程序自己 set_size 触发的事件会被比例检查放过。
fn enforce_window_aspect(window: &tauri::Window, w: u32, h: u32) {
    if w == 0 || h == 0 {
        return;
    }
    if window.is_maximized().unwrap_or(false)
        || window.is_fullscreen().unwrap_or(false)
        || FS_ACTIVE.load(Ordering::SeqCst)
    {
        return;
    }

    let prev = if let Ok(mut last) = LAST_WINDOW_SIZE.lock() {
        let prev = *last;
        *last = Some((w, h));
        prev
    } else {
        None
    };
    let (pw, ph) = prev.unwrap_or((w, h));
    let dw = (w as i64 - pw as i64).abs();
    let dh = (h as i64 - ph as i64).abs();

    let (nw, nh) = if dw >= dh {
        (w, (w as f64 / WINDOW_ASPECT).round() as u32)
    } else {
        ((h as f64 * WINDOW_ASPECT).round() as u32, h)
    };
    if (nw, nh) != (w, h)
        && ((nw as i64 - w as i64).abs() + (nh as i64 - h as i64).abs()) > 1
    {
        let _ = window.set_size(tauri::PhysicalSize::new(nw, nh));
    }
}

fn init_window(app: &tauri::App) -> tauri::Result<()> {    // WebView2 用户数据目录：优先环境变量，默认放 exe 旁边（绿色版）。
    let data_dir = match std::env::var("STEF_WEBVIEW_DIR") {
        Ok(v) if !v.is_empty() => PathBuf::from(v),
        _ => writable_data_dir().join("webview-data"),
    };
    let _ = fs::create_dir_all(&data_dir);

    // Windows WebView2 has historically needed the 1.25 correction; macOS
    // uses the real monitor scale factor (Retina is normally 2.0).
    let mut window_scale = 1.25_f64;
    let settings = load_settings();
    let (mut pw, mut ph) = (990.0_f64, 716.0_f64);
    let mut saved_logical: Option<(f64, f64)> = None;
    if let Some(monitor) = app.primary_monitor()? {
        #[cfg(not(target_os = "windows"))]
        {
            window_scale = monitor.scale_factor().max(0.1);
        }
        let work = monitor.work_area();
        let avail_w = work.size.width as f64 * 0.94;
        let avail_h = work.size.height as f64 * 0.94;
        let mut tw = (avail_w * 0.66).min(1200.0 * window_scale);
        let mut th = tw * 868.0 / 1200.0;
        if th > avail_h {
            th = avail_h;
            tw = th * 1200.0 / 868.0;
        }
        pw = tw;
        ph = th;

        if let Some(ws) = settings.window_size.as_ref() {
            if let [w, h] = ws.as_slice() {
                if w.is_finite() && h.is_finite() && *w > 0.0 && *h > 0.0 {
                    let scale = monitor.scale_factor().max(0.1);
                    let max_w = (work.size.width as f64 / scale * 0.94).max(520.0);
                    let max_h = (work.size.height as f64 / scale * 0.94).max(376.0);
                    let mut ww = w.clamp(520.0, max_w);
                    let mut hh = h.clamp(376.0, max_h);
                    // Keep the window aspect ratio after clamping.
                    if (ww / hh - 1200.0 / 868.0).abs() > 0.02 {
                        hh = ww * 868.0 / 1200.0;
                    }
                    if hh > max_h {
                        hh = max_h;
                        ww = hh * 1200.0 / 868.0;
                    }
                    if ww > max_w {
                        ww = max_w;
                        hh = ww * 868.0 / 1200.0;
                    }
                    saved_logical = Some((ww.max(520.0), hh.max(376.0)));
                }
            }
        }
    }
    let (win_w, win_h) = saved_logical.unwrap_or((pw / window_scale, ph / window_scale));

    let gpu_accel = settings.gpu_accel.unwrap_or(true);
    let browser_args = if gpu_accel {
        "--js-flags=--expose-gc --disk-cache-size=16777216 \
         --disable-background-networking --no-first-run \
         --disable-component-update --disable-default-apps --disable-extensions \
         --disable-sync --metrics-recording-only --no-default-browser-check \
         --renderer-process-limit=1 \
         --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,EdgeCollections,EdgeShoppingAssistant,EdgeSidebar"
            .to_string()
    } else {
        "--disable-gpu \
         --js-flags=--expose-gc --disk-cache-size=16777216 \
         --disable-background-networking --no-first-run \
         --disable-component-update --disable-default-apps --disable-extensions \
         --disable-sync --metrics-recording-only --no-default-browser-check \
         --renderer-process-limit=1 \
         --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,EdgeCollections,EdgeShoppingAssistant,EdgeSidebar"
            .to_string()
    };

    // 等页面按最终尺寸完成首屏排版后再显示，避免"先大后小"的闪动。
    let win = tauri::WebviewWindowBuilder::new(
        app,
        "main",
        tauri::WebviewUrl::App("index.html".into()),
    )
    .title("StefMusic")
    .inner_size(win_w, win_h)
    .min_inner_size(520.0, 376.0)
    .decorations(false)
    .maximizable(false)
    .center()
    .visible(false)
    .data_directory(data_dir)
    .additional_browser_args(&browser_args)
    .build()?;

    let wc = win.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(450));
        let _ = wc.show();
        let _ = wc.set_focus();
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(album: &str, title: &str, disc: Option<u32>, no: Option<u32>, path: &str) -> Track {
        Track {
            id: String::new(),
            title: title.to_string(),
            artist: "A".to_string(),
            album: album.to_string(),
            track_no: no,
            disc_no: disc,
            cover: None,
            src: path.to_string(),
            path: path.to_string(),
            duration: Some(1.0),
            lyrics: None,
        }
    }

    #[test]
    fn album_sort_groups_albums() {
        // 两张专辑的文件名交错，模拟"同一文件夹里放多张专辑"。
        let input = vec![
            t("叶惠美", "叶1", None, Some(1), "/m/01-叶.mp3"),
            t("七里香", "七1", None, Some(1), "/m/01-七.mp3"),
            t("七里香", "七2", None, Some(2), "/m/02-七.mp3"),
            t("叶惠美", "叶2", None, Some(2), "/m/02-叶.mp3"),
            t("七里香", "七3", None, Some(3), "/m/03-七.mp3"),
            t("叶惠美", "叶3", None, Some(3), "/m/03-叶.mp3"),
        ];
        let out = album_sort(input);
        let titles: Vec<&str> = out.iter().map(|x| x.title.as_str()).collect();
        assert_eq!(titles, vec!["叶1", "叶2", "叶3", "七1", "七2", "七3"]);
    }

    #[test]
    fn album_sort_orders_by_disc_then_track() {
        let input = vec![
            t("X", "d2t1", Some(2), Some(1), "/m/a.mp3"),
            t("X", "d1t2", Some(1), Some(2), "/m/b.mp3"),
            t("X", "d1t1", Some(1), Some(1), "/m/c.mp3"),
        ];
        let out = album_sort(input);
        let titles: Vec<&str> = out.iter().map(|x| x.title.as_str()).collect();
        assert_eq!(titles, vec!["d1t1", "d1t2", "d2t1"]);
    }

    #[test]
    fn unknown_album_keeps_first_seen_order() {
        let input = vec![
            t("未知专辑", "B", None, None, "/m/b.mp3"),
            t("未知专辑", "A", None, None, "/m/a.mp3"),
        ];
        let out = album_sort(input);
        assert_eq!(out[0].title, "B");
    }

    #[test]
    fn make_id_is_stable_across_rename_and_move() {
        let a = make_id("T", "Ar", "Al", Some(3.0), true, std::path::Path::new("/x/1.mp3"));
        let b = make_id("T", "Ar", "Al", Some(3.0), true, std::path::Path::new("/y/renamed.mp3"));
        assert_eq!(a, b);
        let c = make_id("T", "Ar", "Al2", Some(3.0), true, std::path::Path::new("/x/1.mp3"));
        assert_ne!(a, c);
    }

    #[test]
    fn make_id_falls_back_to_path_without_tags() {
        let a = make_id("x", "y", "未知专辑", None, false, std::path::Path::new("/p/a.mp3"));
        let b = make_id("x", "y", "未知专辑", None, false, std::path::Path::new("/p/a.mp3"));
        let c = make_id("x", "y", "未知专辑", None, false, std::path::Path::new("/p/b.mp3"));
        assert_eq!(a, b);
        assert_ne!(a, c);
    }
}
