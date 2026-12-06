//! 封面/图片专用协议。音频不再走这里（由 Rust 播放引擎直接读文件），
//! 所以这里只处理图片，并对异常大的文件做保护，避免整文件读进内存。

use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use image::ImageReader;

/// 单次响应上限。封面不可能这么大，超过基本是调用方传错了路径。
const MAX_BYTES: u64 = 64 * 1024 * 1024;

pub fn media_response(path: &str, range: Option<&str>) -> tauri::http::Response<Vec<u8>> {
    let p = PathBuf::from(path);
    let mut file = match File::open(&p) {
        Ok(f) => f,
        Err(_) => return simple(404, "not found"),
    };
    let total = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => return simple(500, "no metadata"),
    };
    if total == 0 {
        return simple(404, "empty");
    }
    if total > MAX_BYTES {
        return simple(413, "too large");
    }

    let mut mime = mime_for(path);
    let (start, end) = match range.and_then(parse_range) {
        Some((s, e)) => {
            let s = s.min(total - 1);
            let e = e.unwrap_or(total - 1).min(total - 1);
            if s > e {
                return simple(416, "bad range");
            }
            (s, e)
        }
        None => (0, total - 1),
    };
    let len = end - start + 1;
    let mut buf = vec![0u8; len as usize];
    if file.seek(SeekFrom::Start(start)).is_err() || file.read_exact(&mut buf).is_err() {
        return simple(500, "read failed");
    }

    // 以文件头为准（封面缓存用的是 .img 扩展名，内容可能是 png/jpeg/webp）
    if buf.starts_with(&[0x89, b'P', b'N', b'G']) {
        mime = "image/png";
    } else if buf.starts_with(&[0xFF, 0xD8]) {
        mime = "image/jpeg";
    } else if buf.len() > 12 && &buf[0..4] == b"RIFF" && &buf[8..12] == b"WEBP" {
        mime = "image/webp";
    } else if buf.starts_with(b"GIF8") {
        mime = "image/gif";
    }

    let partial = range.is_some();
    let mut b = tauri::http::Response::builder()
        .status(if partial { 206 } else { 200 })
        .header("Content-Type", mime)
        .header("Content-Length", len.to_string())
        .header("Accept-Ranges", "bytes")
        .header("Access-Control-Allow-Origin", "*")
        .header("Cache-Control", "public, max-age=31536000, immutable");
    if partial {
        b = b.header("Content-Range", format!("bytes {}-{}/{}", start, end, total));
    }
    b.body(buf).unwrap_or_else(|_| simple(500, "build failed"))
}

pub fn thumb_response(path: &str, width: u32, cache_dir: &Path) -> tauri::http::Response<Vec<u8>> {
    let width = width.clamp(48, 768);
    let p = PathBuf::from(path);
    let key = format!("{}-{width}.jpg", fnv(path));
    let out = cache_dir.join(key);
    let bytes = if let Ok(b) = fs::read(&out) {
        b
    } else {
        let Ok(reader) = ImageReader::open(&p) else {
            return simple(404, "not found");
        };
        let Ok(reader) = reader.with_guessed_format() else {
            return simple(415, "unsupported image");
        };
        let Ok(img) = reader.decode() else {
            return simple(415, "decode failed");
        };
        let thumb = img.thumbnail(width, width).to_rgb8();
        let mut buf = Vec::new();
        let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 82);
        if enc.encode_image(&thumb).is_err() {
            return simple(500, "encode failed");
        }
        let _ = fs::create_dir_all(cache_dir);
        let _ = fs::write(&out, &buf);
        buf
    };
    tauri::http::Response::builder()
        .status(200)
        .header("Content-Type", "image/jpeg")
        .header("Content-Length", bytes.len().to_string())
        .header("Access-Control-Allow-Origin", "*")
        .header("Cache-Control", "public, max-age=31536000, immutable")
        .body(bytes)
        .unwrap_or_else(|_| simple(500, "build failed"))
}

pub fn thumb_width_from_uri(uri: &str) -> Option<u32> {
    let query = uri.split_once('?')?.1;
    query
        .split('&')
        .find_map(|kv| kv.strip_prefix("w="))
        .and_then(|v| v.parse().ok())
}

fn fnv(s: &str) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

fn simple(code: u16, msg: &str) -> tauri::http::Response<Vec<u8>> {
    tauri::http::Response::builder()
        .status(code)
        .header("Content-Type", "text/plain")
        .header("Access-Control-Allow-Origin", "*")
        .body(msg.as_bytes().to_vec())
        .unwrap()
}

/// 解析 "bytes=start-end" / "bytes=start-" / "bytes=-suffix"
fn parse_range(v: &str) -> Option<(u64, Option<u64>)> {
    let s = v.trim().strip_prefix("bytes=")?;
    let (a, b) = s.split_once('-')?;
    if a.is_empty() {
        let n: u64 = b.trim().parse().ok()?;
        Some((0, Some(n.saturating_sub(1))))
    } else {
        let start: u64 = a.trim().parse().ok()?;
        let end = if b.trim().is_empty() {
            None
        } else {
            Some(b.trim().parse::<u64>().ok()?)
        };
        Some((start, end))
    }
}

fn mime_for(path: &str) -> &'static str {
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "jpg" | "jpeg" | "img" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => "application/octet-stream",
    }
}

/// 解析 stefmedia://localhost/audio?p=<urlencoded>
pub fn path_from_uri(uri: &str) -> Option<String> {
    let idx = uri.find('?')?;
    let query = &uri[idx + 1..];
    let raw = query
        .split('&')
        .find_map(|kv| kv.strip_prefix("p="))
        .or_else(|| query.split('&').find_map(|kv| kv.strip_prefix("path=")))?;
    Some(percent_decode(raw))
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
            if let Ok(v) = u8::from_str_radix(hex, 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}
