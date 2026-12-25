use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::error::{AppError, AppResult};
use super::stats::cache_db_path;

const WE_APP_ID: &str = "431960";
const MAX_SCAN_ITEMS: usize = 500;
const MAX_PROJECT_JSON_BYTES: u64 = 512 * 1024;
const MAX_SKIN_JSON_BYTES: usize = 512 * 1024;
const MAX_MEDIA_HEADER_LINE_BYTES: usize = 8 * 1024;
const MAX_MEDIA_HEADERS: usize = 64;
const MAX_MEDIA_CONNECTIONS: usize = 32;
const MAX_MEDIA_REGISTRY_ENTRIES: usize = 2048;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamWallpaperItem {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub playable_kind: String,
    pub preview_url: Option<String>,
    pub media_url: Option<String>,
    pub file_path: String,
    pub workshop_dir: String,
    pub modified_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamWallpaperScanResult {
    pub workshop_roots: Vec<String>,
    pub items: Vec<SteamWallpaperItem>,
    pub media_base_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisteredWallpaperMedia {
    pub media_url: String,
    pub playable_kind: String,
    pub file_path: String,
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomSkinFileEntry {
    pub id: String,
    pub file_path: String,
    pub raw_json: String,
}

struct MediaServerState {
    base_url: String,
    token: String,
}

static MEDIA_SERVER: OnceLock<Result<MediaServerState, String>> = OnceLock::new();
static MEDIA_REGISTRY: LazyLock<Mutex<HashMap<String, PathBuf>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static ACTIVE_MEDIA_CONNECTIONS: AtomicUsize = AtomicUsize::new(0);

struct MediaConnectionGuard;

impl Drop for MediaConnectionGuard {
    fn drop(&mut self) {
        ACTIVE_MEDIA_CONNECTIONS.fetch_sub(1, Ordering::AcqRel);
    }
}

fn try_acquire_media_connection() -> Option<MediaConnectionGuard> {
    let mut current = ACTIVE_MEDIA_CONNECTIONS.load(Ordering::Acquire);
    while current < MAX_MEDIA_CONNECTIONS {
        match ACTIVE_MEDIA_CONNECTIONS.compare_exchange_weak(
            current,
            current + 1,
            Ordering::AcqRel,
            Ordering::Acquire,
        ) {
            Ok(_) => return Some(MediaConnectionGuard),
            Err(actual) => current = actual,
        }
    }
    None
}

fn generate_media_token() -> String {
    let mut bytes = [0u8; 32];
    let filled_os = {
        #[cfg(target_os = "windows")]
        {
            use windows_sys::Win32::Security::Cryptography::{
                BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
            };
            let status = unsafe {
                BCryptGenRandom(
                    std::ptr::null_mut(),
                    bytes.as_mut_ptr(),
                    bytes.len() as u32,
                    BCRYPT_USE_SYSTEM_PREFERRED_RNG,
                )
            };
            status == 0
        }
        #[cfg(not(target_os = "windows"))]
        {
            false
        }
    };
    if !filled_os {
        let mut hasher = Sha256::new();
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        hasher.update(now.to_le_bytes());
        hasher.update(std::process::id().to_le_bytes());
        hasher.update((&bytes as *const _ as usize).to_le_bytes());
        let digest = hasher.finalize();
        bytes.copy_from_slice(&digest[..32]);
    }
    let mut hex = String::with_capacity(64);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&a, &b) in left.iter().zip(right.iter()) {
        diff |= a ^ b;
    }
    diff == 0
}

fn is_allowed_media_host(host: Option<&str>, port: u16) -> bool {
    let Some(host) = host.map(str::trim).filter(|h| !h.is_empty()) else {
        return false;
    };
    let lower = host.to_ascii_lowercase();
    lower == format!("127.0.0.1:{port}") || lower == format!("localhost:{port}")
}

fn allowed_media_origin(origin: Option<&str>) -> Result<Option<String>, ()> {
    let Some(origin) = origin.map(str::trim).filter(|o| !o.is_empty()) else {
        return Ok(None);
    };
    let normalized = origin.trim_end_matches('/');
    let allowed = matches!(
        normalized.to_ascii_lowercase().as_str(),
        "http://tauri.localhost"
            | "https://tauri.localhost"
            | "tauri://localhost"
            | "http://127.0.0.1:14200"
            | "http://localhost:14200"
    );
    if allowed {
        Ok(Some(normalized.to_string()))
    } else {
        Err(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ByteRangeOutcome {
    Full,
    Partial { start: u64, end: u64 },
    Unsatisfiable,
}

fn parse_byte_range(range_header: Option<&str>, total_len: u64) -> ByteRangeOutcome {
    let Some(header) = range_header.map(str::trim).filter(|h| !h.is_empty()) else {
        return ByteRangeOutcome::Full;
    };
    let Some(spec) = header
        .strip_prefix("bytes=")
        .or_else(|| header.strip_prefix("BYTES="))
    else {
        return ByteRangeOutcome::Full;
    };
    if total_len == 0 {
        return ByteRangeOutcome::Unsatisfiable;
    }
    let first_range = spec.split(',').next().unwrap_or("").trim();
    let Some((start_str, end_str)) = first_range.split_once('-') else {
        return ByteRangeOutcome::Unsatisfiable;
    };
    let start_str = start_str.trim();
    let end_str = end_str.trim();

    if start_str.is_empty() {
        // 后缀范围：bytes=-N -> 最后 N 个字节
        let Ok(suffix) = end_str.parse::<u64>() else {
            return ByteRangeOutcome::Unsatisfiable;
        };
        if suffix == 0 {
            return ByteRangeOutcome::Unsatisfiable;
        }
        let start = total_len.saturating_sub(suffix);
        return ByteRangeOutcome::Partial {
            start,
            end: total_len - 1,
        };
    }

    let Ok(start) = start_str.parse::<u64>() else {
        return ByteRangeOutcome::Unsatisfiable;
    };
    if start >= total_len {
        return ByteRangeOutcome::Unsatisfiable;
    }

    let end = if end_str.is_empty() {
        total_len - 1
    } else {
        let Ok(parsed_end) = end_str.parse::<u64>() else {
            return ByteRangeOutcome::Unsatisfiable;
        };
        if parsed_end < start {
            return ByteRangeOutcome::Unsatisfiable;
        }
        parsed_end.min(total_len - 1)
    };

    ByteRangeOutcome::Partial { start, end }
}

fn ensure_media_server() -> AppResult<&'static MediaServerState> {
    let state = MEDIA_SERVER.get_or_init(|| {
        let token = generate_media_token();
        let listener = TcpListener::bind("127.0.0.1:0")
            .map_err(|error| format!("启动本地壁纸媒体服务失败：{error}"))?;
        let port = listener
            .local_addr()
            .map_err(|error| format!("获取本地壁纸媒体端口失败：{error}"))?
            .port();
        let token_clone = token.clone();

        thread::Builder::new()
            .name("lol-stats-wallpaper-media".to_string())
            .spawn(move || {
                for mut stream in listener.incoming().flatten() {
                    let Some(guard) = try_acquire_media_connection() else {
                        let _ = stream.write_all(
                            b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        );
                        continue;
                    };
                    let expected = token_clone.clone();
                    let spawn_res = thread::Builder::new()
                        .name("lol-stats-wallpaper-conn".to_string())
                        .spawn(move || {
                            let _guard = guard;
                            let _ = handle_media_connection(stream, port, &expected);
                        });
                    if spawn_res.is_err() {
                        tracing::warn!("无法创建壁纸媒体连接线程");
                    }
                }
            })
            .map_err(|error| format!("启动本地壁纸媒体线程失败：{error}"))?;

        Ok(MediaServerState {
            base_url: format!("http://127.0.0.1:{port}"),
            token,
        })
    });

    state
        .as_ref()
        .map_err(|error| AppError::LcuUnavailable(error.clone()))
}

fn register_media_path(path: &Path) -> Option<String> {
    let canonical = fs::canonicalize(path).ok()?;
    if !canonical.is_file() {
        return None;
    }
    let key = format!("{:x}", md5::compute(canonical.to_string_lossy().as_bytes()));
    if let Ok(mut reg) = MEDIA_REGISTRY.lock() {
        if reg.len() >= MAX_MEDIA_REGISTRY_ENTRIES && !reg.contains_key(&key) {
            let remove_count = reg.len() / 2;
            let keys_to_remove: Vec<String> = reg.keys().take(remove_count).cloned().collect();
            for stale_key in keys_to_remove {
                reg.remove(&stale_key);
            }
        }
        reg.insert(key.clone(), canonical);
    }
    let srv = ensure_media_server().ok()?;
    Some(format!("{}/file/{}?t={}", srv.base_url, key, srv.token))
}

fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mov") => "video/quicktime",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        _ => "application/octet-stream",
    }
}

fn is_video_ext(ext: &str) -> bool {
    matches!(ext, "mp4" | "webm" | "mov" | "m4v")
}

fn is_image_ext(ext: &str) -> bool {
    matches!(ext, "jpg" | "jpeg" | "png" | "webp" | "gif")
}

fn read_bounded_line(reader: &mut BufReader<TcpStream>, out: &mut String) -> std::io::Result<usize> {
    out.clear();
    let bytes = reader
        .by_ref()
        .take((MAX_MEDIA_HEADER_LINE_BYTES + 1) as u64)
        .read_line(out)?;
    if bytes > MAX_MEDIA_HEADER_LINE_BYTES {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "header line too long",
        ));
    }
    Ok(bytes)
}

fn handle_media_connection(
    mut stream: TcpStream,
    port: u16,
    expected_token: &str,
) -> std::io::Result<()> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request_line = String::new();
    let Ok(bytes_read) = read_bounded_line(&mut reader, &mut request_line) else {
        let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return Ok(());
    };
    if bytes_read == 0 {
        return Ok(());
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    if method != "GET" && method != "HEAD" {
        let _ = stream.write_all(b"HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return Ok(());
    }

    let mut range_header: Option<String> = None;
    let mut host_header: Option<String> = None;
    let mut origin_header: Option<String> = None;
    let mut header_count = 0usize;
    let mut line = String::new();
    loop {
        let Ok(n) = read_bounded_line(&mut reader, &mut line) else {
            let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            return Ok(());
        };
        if n == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            break;
        }
        header_count += 1;
        if header_count > MAX_MEDIA_HEADERS {
            let _ = stream.write_all(b"HTTP/1.1 431 Request Header Fields Too Large\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            return Ok(());
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let k = k.trim();
            if k.eq_ignore_ascii_case("range") {
                range_header = Some(v.trim().to_string());
            } else if k.eq_ignore_ascii_case("host") {
                host_header = Some(v.trim().to_string());
            } else if k.eq_ignore_ascii_case("origin") {
                origin_header = Some(v.trim().to_string());
            }
        }
    }

    if !is_allowed_media_host(host_header.as_deref(), port) {
        let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return Ok(());
    }
    let Ok(cors_origin) = allowed_media_origin(origin_header.as_deref()) else {
        let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return Ok(());
    };

    let (path_part, query_part) = target.split_once('?').unwrap_or((target, ""));
    let token_ok = query_part.split('&').any(|kv| {
        kv.strip_prefix("t=")
            .map(|provided| constant_time_eq(provided.as_bytes(), expected_token.as_bytes()))
            .unwrap_or(false)
    });
    let key = path_part.strip_prefix("/file/").unwrap_or("");
    if !token_ok || key.is_empty() {
        let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return Ok(());
    }

    let file_path = MEDIA_REGISTRY
        .lock()
        .ok()
        .and_then(|reg| reg.get(key).cloned());
    let Some(file_path) = file_path else {
        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return Ok(());
    };

    let mut file = match File::open(&file_path) {
        Ok(f) => f,
        Err(_) => {
            let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            return Ok(());
        }
    };
    let total_len = file.metadata()?.len();
    let mime = mime_for_path(&file_path);

    let (status_line, start, end) = match parse_byte_range(range_header.as_deref(), total_len) {
        ByteRangeOutcome::Full => ("HTTP/1.1 200 OK", 0, total_len.saturating_sub(1)),
        ByteRangeOutcome::Partial { start, end } => ("HTTP/1.1 206 Partial Content", start, end),
        ByteRangeOutcome::Unsatisfiable => {
            let resp = format!(
                "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total_len}\r\nContent-Length: 0\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
            );
            stream.write_all(resp.as_bytes())?;
            return Ok(());
        }
    };

    let content_len = if total_len == 0 {
        0
    } else {
        end.saturating_sub(start).saturating_add(1)
    };
    let mut headers = format!(
        "{status_line}\r\nContent-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Length: {content_len}\r\nX-Content-Type-Options: nosniff\r\nCache-Control: private, max-age=3600\r\nConnection: close\r\n"
    );
    if let Some(origin) = cors_origin {
        headers.push_str(&format!("Access-Control-Allow-Origin: {origin}\r\nVary: Origin\r\n"));
    }
    if status_line.contains("206") {
        headers.push_str(&format!("Content-Range: bytes {start}-{end}/{total_len}\r\n"));
    }
    headers.push_str("\r\n");
    stream.write_all(headers.as_bytes())?;

    if method == "HEAD" || content_len == 0 {
        return Ok(());
    }

    file.seek(SeekFrom::Start(start))?;
    let mut remaining = content_len;
    let mut buf = [0u8; 64 * 1024];
    while remaining > 0 {
        let to_read = (remaining as usize).min(buf.len());
        let n = file.read(&mut buf[..to_read])?;
        if n == 0 {
            break;
        }
        stream.write_all(&buf[..n])?;
        remaining -= n as u64;
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn query_steam_registry_path() -> Option<String> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};

    fn wide_nul(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    let subkey = wide_nul(r"Software\Valve\Steam");
    let value_name = wide_nul("SteamPath");
    let mut size_bytes = 0u32;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            value_name.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut size_bytes,
        )
    };
    if status != 0 || !(2..=65_536).contains(&size_bytes) {
        return None;
    }

    let mut buffer = vec![0u16; (size_bytes as usize).div_ceil(2)];
    let mut out_bytes = (buffer.len() * 2) as u32;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            value_name.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buffer.as_mut_ptr() as *mut std::ffi::c_void,
            &mut out_bytes,
        )
    };
    if status != 0 {
        return None;
    }

    let units = (out_bytes as usize / 2).min(buffer.len());
    let slice = &buffer[..units];
    let len = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
    let val = OsString::from_wide(&slice[..len])
        .to_string_lossy()
        .trim()
        .to_string();
    (!val.is_empty()).then(|| val.replace('/', "\\"))
}

#[cfg(not(target_os = "windows"))]
fn query_steam_registry_path() -> Option<String> {
    None
}

fn parse_vdf_library_paths(vdf_text: &str) -> (Vec<PathBuf>, Vec<PathBuf>) {
    let mut matched = Vec::new();
    let mut all = Vec::new();
    let mut current_path: Option<String> = None;
    let mut current_path_depth: usize = 0;
    let mut current_has_we = false;
    let mut brace_depth: usize = 0;

    let flush_current = |current_path: &mut Option<String>,
                         current_has_we: &mut bool,
                         matched: &mut Vec<PathBuf>,
                         all: &mut Vec<PathBuf>| {
        if let Some(p) = current_path.take() {
            let pb = PathBuf::from(p.replace("\\\\", "\\").replace('/', "\\"));
            if *current_has_we {
                matched.push(pb.clone());
            }
            all.push(pb);
        }
        *current_has_we = false;
    };

    for line in vdf_text.lines() {
        let trimmed = line.trim();
        let mut tokens = Vec::new();
        let mut in_quotes = false;
        let mut token_start = 0usize;
        let mut escaped = false;
        let mut open_braces = 0usize;
        let mut close_braces = 0usize;

        for (idx, ch) in trimmed.char_indices() {
            if escaped {
                escaped = false;
                continue;
            }
            if ch == '\\' && in_quotes {
                escaped = true;
                continue;
            }
            if ch == '"' {
                if in_quotes {
                    tokens.push(&trimmed[token_start..idx]);
                    in_quotes = false;
                } else {
                    in_quotes = true;
                    token_start = idx + 1;
                }
            } else if !in_quotes {
                if ch == '{' {
                    open_braces += 1;
                } else if ch == '}' {
                    close_braces += 1;
                }
            }
        }

        if tokens.len() >= 2 {
            if tokens[0].eq_ignore_ascii_case("path") {
                flush_current(&mut current_path, &mut current_has_we, &mut matched, &mut all);
                current_path = Some(tokens[1].to_string());
                current_path_depth = brace_depth;
            } else if tokens[0] == WE_APP_ID && current_path.is_some() {
                current_has_we = true;
            }
        }

        brace_depth = brace_depth.saturating_add(open_braces);
        if close_braces > 0 {
            brace_depth = brace_depth.saturating_sub(close_braces);
            if current_path.is_some() && brace_depth < current_path_depth {
                flush_current(&mut current_path, &mut current_has_we, &mut matched, &mut all);
            }
        }
    }

    flush_current(&mut current_path, &mut current_has_we, &mut matched, &mut all);
    (matched, all)
}

fn discover_steam_workshop_roots(custom_dir: Option<&str>) -> Vec<PathBuf> {
    let mut roots = Vec::<PathBuf>::new();
    let mut seen = HashSet::<String>::new();
    let mut push_workshop = |p: PathBuf| {
        if !p.is_dir() {
            return;
        }
        let canon = fs::canonicalize(&p).unwrap_or(p);
        let key = canon.to_string_lossy().to_ascii_lowercase();
        if seen.insert(key) {
            roots.push(canon);
        }
    };

    if let Some(raw) = custom_dir.map(str::trim).filter(|s| !s.is_empty()) {
        let pb = PathBuf::from(raw);
        let direct = pb.join("steamapps").join("workshop").join("content").join(WE_APP_ID);
        if direct.is_dir() {
            push_workshop(direct);
        } else {
            push_workshop(pb);
        }
    }

    let mut steam_bases = Vec::<PathBuf>::new();
    if let Some(reg) = query_steam_registry_path() {
        steam_bases.push(PathBuf::from(reg));
    }
    if let Some(pf86) = std::env::var_os("ProgramFiles(x86)") {
        steam_bases.push(PathBuf::from(pf86).join("Steam"));
    }
    if let Some(pf) = std::env::var_os("ProgramFiles") {
        steam_bases.push(PathBuf::from(pf).join("Steam"));
    }
    for drive in ['C', 'D', 'E', 'F', 'G'] {
        steam_bases.push(PathBuf::from(format!("{drive}:\\Steam")));
        steam_bases.push(PathBuf::from(format!("{drive}:\\SteamLibrary")));
        steam_bases.push(PathBuf::from(format!("{drive}:\\Program Files (x86)\\Steam")));
    }

    let mut lib_roots = Vec::<PathBuf>::new();
    for base in &steam_bases {
        if !base.is_dir() {
            continue;
        }
        for rel in ["steamapps\\libraryfolders.vdf", "config\\libraryfolders.vdf"] {
            let vdf = base.join(rel);
            if let Ok(text) = fs::read_to_string(&vdf) {
                let (matched, all) = parse_vdf_library_paths(&text);
                lib_roots.extend(matched);
                lib_roots.extend(all);
            }
        }
        lib_roots.push(base.clone());
    }

    for lib in lib_roots {
        push_workshop(
            lib.join("steamapps")
                .join("workshop")
                .join("content")
                .join(WE_APP_ID),
        );
    }

    roots
}

fn safe_child_file(item_dir: &Path, rel: &str) -> Option<PathBuf> {
    let trimmed = rel.trim();
    if trimmed.is_empty() || trimmed.contains("..") || trimmed.starts_with('/') || trimmed.starts_with('\\') {
        return None;
    }
    let candidate = item_dir.join(trimmed);
    let canon_root = fs::canonicalize(item_dir).ok()?;
    let canon_file = fs::canonicalize(&candidate).ok()?;
    if !canon_file.starts_with(&canon_root) || !canon_file.is_file() {
        return None;
    }
    Some(canon_file)
}

fn find_preview_file(item_dir: &Path, project: &Value) -> Option<PathBuf> {
    if let Some(rel) = project.get("preview").and_then(Value::as_str) {
        if let Some(p) = safe_child_file(item_dir, rel) {
            return Some(p);
        }
    }
    for name in ["preview.jpg", "preview.jpeg", "preview.png", "preview.webp", "preview.gif"] {
        if let Some(p) = safe_child_file(item_dir, name) {
            return Some(p);
        }
    }
    None
}

pub fn scan_steam_wallpapers(custom_dir: Option<&str>) -> SteamWallpaperScanResult {
    let media_base_url = ensure_media_server()
        .map(|srv| srv.base_url.clone())
        .unwrap_or_default();
    let workshop_roots = discover_steam_workshop_roots(custom_dir);
    let mut items = Vec::<SteamWallpaperItem>::new();
    let mut seen_ids = HashSet::<String>::new();

    for root in &workshop_roots {
        let Ok(entries) = fs::read_dir(root) else {
            continue;
        };
        for entry in entries.flatten() {
            if items.len() >= MAX_SCAN_ITEMS {
                break;
            }
            let item_dir = entry.path();
            if !item_dir.is_dir() {
                continue;
            }
            let Some(id) = item_dir.file_name().and_then(|n| n.to_str()).map(str::to_string) else {
                continue;
            };
            if !id.chars().all(|c| c.is_ascii_digit()) || !seen_ids.insert(id.clone()) {
                continue;
            }

            let proj_path = item_dir.join("project.json");
            let Ok(meta) = fs::metadata(&proj_path) else {
                continue;
            };
            if meta.len() > MAX_PROJECT_JSON_BYTES {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&proj_path) else {
                continue;
            };
            let cleaned = raw.trim_start_matches('\u{feff}').trim();
            let Ok(project) = serde_json::from_str::<Value>(cleaned) else {
                continue;
            };

            let title = project
                .get("title")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&id)
                .to_string();
            let raw_kind = project
                .get("type")
                .and_then(Value::as_str)
                .unwrap_or("scene")
                .trim()
                .to_ascii_lowercase();
            let preview_file = find_preview_file(&item_dir, &project);
            let preview_url = preview_file.as_deref().and_then(register_media_path);

            let declared_file = project
                .get("file")
                .and_then(Value::as_str)
                .and_then(|rel| safe_child_file(&item_dir, rel));

            let (media_path, playable_kind) = match declared_file {
                Some(ref f) => {
                    let ext = f
                        .extension()
                        .and_then(|e| e.to_str())
                        .map(|s| s.to_ascii_lowercase())
                        .unwrap_or_default();
                    if is_video_ext(&ext) {
                        (Some(f.clone()), "video".to_string())
                    } else if is_image_ext(&ext) {
                        (Some(f.clone()), "image".to_string())
                    } else {
                        (preview_file.clone(), "image".to_string())
                    }
                }
                None => (preview_file.clone(), "image".to_string()),
            };

            let Some(chosen_path) = media_path else {
                continue;
            };
            let media_url = register_media_path(&chosen_path);
            let modified_ms = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);

            items.push(SteamWallpaperItem {
                id,
                title,
                kind: raw_kind,
                playable_kind,
                preview_url,
                media_url,
                file_path: chosen_path.to_string_lossy().to_string(),
                workshop_dir: item_dir.to_string_lossy().to_string(),
                modified_ms,
            });
        }
    }

    // 视频壁纸优先展示，再按修改时间倒序
    items.sort_by(|a, b| {
        let a_vid = a.playable_kind == "video";
        let b_vid = b.playable_kind == "video";
        b_vid
            .cmp(&a_vid)
            .then_with(|| b.modified_ms.cmp(&a.modified_ms))
    });

    SteamWallpaperScanResult {
        workshop_roots: workshop_roots
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect(),
        items,
        media_base_url,
    }
}

fn is_unc_or_device_path(raw: &str) -> bool {
    raw.starts_with(r"\\") || raw.starts_with("//")
}

pub fn register_wallpaper_file(file_path: &str) -> AppResult<RegisteredWallpaperMedia> {
    let trimmed = file_path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("请输入有效的壁纸文件路径".to_string()));
    }
    if is_unc_or_device_path(trimmed) {
        return Err(AppError::InvalidInput(
            "不支持网络共享路径（UNC）或设备路径作为本地壁纸".to_string(),
        ));
    }
    let path = PathBuf::from(trimmed);
    if !path.is_file() {
        return Err(AppError::InvalidInput("未找到该壁纸文件".to_string()));
    }
    let _ = ensure_media_server()?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let playable_kind = if is_video_ext(&ext) {
        "video"
    } else if is_image_ext(&ext) {
        "image"
    } else {
        return Err(AppError::InvalidInput(
            "仅支持 mp4 / webm / mov / jpg / png / webp / gif 格式壁纸".to_string(),
        ));
    };
    let media_url = register_media_path(&path)
        .ok_or_else(|| AppError::InvalidInput("无法注册该壁纸文件".to_string()))?;
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("wallpaper")
        .to_string();

    Ok(RegisteredWallpaperMedia {
        media_url,
        playable_kind: playable_kind.to_string(),
        file_path: path.to_string_lossy().to_string(),
        file_name,
    })
}

pub fn skins_dir_path() -> AppResult<PathBuf> {
    let db_path = cache_db_path()
        .ok_or_else(|| AppError::LcuUnavailable("无法定位本地数据目录".to_string()))?;
    let dir = db_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("skins");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn is_windows_reserved_device_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name);
    matches!(
        stem.to_ascii_uppercase().as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn clean_skin_id_strict(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > 64
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        || is_windows_reserved_device_name(trimmed)
    {
        return None;
    }
    Some(trimmed.to_string())
}

fn sanitize_skin_id(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(64)
        .collect();
    if cleaned.is_empty() {
        format!("custom-skin-{}", chrono::Local::now().timestamp())
    } else if is_windows_reserved_device_name(&cleaned) {
        format!("skin-{cleaned}")
    } else {
        cleaned
    }
}

pub fn list_custom_skins() -> Vec<CustomSkinFileEntry> {
    let Ok(dir) = skins_dir_path() else {
        return Vec::new();
    };
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.len() > MAX_SKIN_JSON_BYTES as u64 {
            continue;
        }
        let Ok(raw_json) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(parsed) = serde_json::from_str::<Value>(&raw_json) else {
            continue;
        };
        let id = parsed
            .get("id")
            .and_then(Value::as_str)
            .map(sanitize_skin_id)
            .unwrap_or_else(|| {
                path.file_stem()
                    .and_then(|s| s.to_str())
                    .map(sanitize_skin_id)
                    .unwrap_or_default()
            });
        out.push(CustomSkinFileEntry {
            id,
            file_path: path.to_string_lossy().to_string(),
            raw_json,
        });
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

pub fn save_custom_skin(raw_json: &str) -> AppResult<CustomSkinFileEntry> {
    if raw_json.len() > MAX_SKIN_JSON_BYTES {
        return Err(AppError::InvalidInput("皮肤包 JSON 体积过大（上限 512 KB）".to_string()));
    }
    let mut parsed: Value = serde_json::from_str(raw_json.trim())
        .map_err(|err| AppError::InvalidInput(format!("皮肤包 JSON 格式无效：{err}")))?;
    let Some(obj) = parsed.as_object_mut() else {
        return Err(AppError::InvalidInput("皮肤包根节点必须是 JSON 对象".to_string()));
    };
    let id = obj
        .get("id")
        .and_then(Value::as_str)
        .map(sanitize_skin_id)
        .unwrap_or_else(|| sanitize_skin_id(""));
    obj.insert("id".to_string(), Value::String(id.clone()));
    if !obj.contains_key("name") {
        obj.insert("name".to_string(), Value::String(id.clone()));
    }

    let formatted = serde_json::to_string_pretty(&parsed)
        .map_err(|err| AppError::InvalidInput(format!("序列化皮肤包失败：{err}")))?;
    let dir = skins_dir_path()?;
    let file_path = dir.join(format!("{id}.json"));
    let temp_path = dir.join(format!("{id}.tmp.json"));
    if let Err(err) = fs::write(&temp_path, formatted.as_bytes()).and_then(|()| fs::rename(&temp_path, &file_path)) {
        let _ = fs::remove_file(&temp_path);
        return Err(err.into());
    }

    Ok(CustomSkinFileEntry {
        id,
        file_path: file_path.to_string_lossy().to_string(),
        raw_json: formatted,
    })
}

pub fn delete_custom_skin(id: &str) -> AppResult<bool> {
    let Some(clean_id) = clean_skin_id_strict(id) else {
        return Err(AppError::InvalidInput("皮肤 ID 无效".to_string()));
    };
    let dir = skins_dir_path()?;
    let target = dir.join(format!("{clean_id}.json"));
    if target.is_file() {
        fs::remove_file(target)?;
        return Ok(true);
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_byte_range_handles_standard_suffix_open_and_invalid_ranges() {
        assert_eq!(parse_byte_range(None, 1000), ByteRangeOutcome::Full);
        assert_eq!(
            parse_byte_range(Some("bytes=0-99"), 1000),
            ByteRangeOutcome::Partial { start: 0, end: 99 }
        );
        assert_eq!(
            parse_byte_range(Some("bytes=900-2000"), 1000),
            ByteRangeOutcome::Partial { start: 900, end: 999 }
        );
        assert_eq!(
            parse_byte_range(Some("bytes=250-"), 1000),
            ByteRangeOutcome::Partial { start: 250, end: 999 }
        );
        assert_eq!(
            parse_byte_range(Some("bytes=-200"), 1000),
            ByteRangeOutcome::Partial { start: 800, end: 999 }
        );
        assert_eq!(
            parse_byte_range(Some("bytes=-5000"), 1000),
            ByteRangeOutcome::Partial { start: 0, end: 999 }
        );
        assert_eq!(
            parse_byte_range(Some("bytes=-0"), 1000),
            ByteRangeOutcome::Unsatisfiable
        );
        assert_eq!(
            parse_byte_range(Some("bytes=1000-1001"), 1000),
            ByteRangeOutcome::Unsatisfiable
        );
        assert_eq!(
            parse_byte_range(Some("bytes=500-400"), 1000),
            ByteRangeOutcome::Unsatisfiable
        );
        assert_eq!(
            parse_byte_range(Some("bytes=0-0"), 0),
            ByteRangeOutcome::Unsatisfiable
        );
    }

    #[test]
    fn media_host_and_origin_validation_blocks_untrusted_callers() {
        assert!(is_allowed_media_host(Some("127.0.0.1:43210"), 43210));
        assert!(is_allowed_media_host(Some("LOCALHOST:43210"), 43210));
        assert!(!is_allowed_media_host(Some("127.0.0.1:9999"), 43210));
        assert!(!is_allowed_media_host(Some("evil.example:43210"), 43210));
        assert!(!is_allowed_media_host(None, 43210));

        assert_eq!(allowed_media_origin(None), Ok(None));
        assert_eq!(
            allowed_media_origin(Some("http://tauri.localhost/")),
            Ok(Some("http://tauri.localhost".to_string()))
        );
        assert_eq!(
            allowed_media_origin(Some("http://127.0.0.1:14200")),
            Ok(Some("http://127.0.0.1:14200".to_string()))
        );
        assert!(allowed_media_origin(Some("https://evil.example")).is_err());
    }

    #[test]
    fn parse_vdf_library_paths_handles_nested_apps_block() {
        let sample = r#"
"libraryfolders"
{
    "0"
    {
        "path"      "C:\\Program Files (x86)\\Steam"
        "apps"
        {
            "730"       "12345"
        }
    }
    "1"
    {
        "path"      "D:\\SteamLibrary"
        "apps"
        {
            "431960"    "98765"
        }
    }
}
"#;
        let (matched, all) = parse_vdf_library_paths(sample);
        assert_eq!(matched, vec![PathBuf::from(r"D:\SteamLibrary")]);
        assert_eq!(
            all,
            vec![
                PathBuf::from(r"C:\Program Files (x86)\Steam"),
                PathBuf::from(r"D:\SteamLibrary"),
            ]
        );
    }

    #[test]
    fn unc_and_reserved_skin_id_guards_work() {
        assert!(is_unc_or_device_path(r"\\server\share\bg.mp4"));
        assert!(is_unc_or_device_path(r"\\?\C:\bg.mp4"));
        assert!(is_unc_or_device_path("//server/share/bg.mp4"));
        assert!(!is_unc_or_device_path(r"C:\Users\demo\bg.mp4"));

        assert_eq!(clean_skin_id_strict("my-skin_1"), Some("my-skin_1".to_string()));
        assert_eq!(clean_skin_id_strict("../escape"), None);
        assert_eq!(clean_skin_id_strict("CON"), None);
        assert_eq!(clean_skin_id_strict("nul"), None);
        assert_eq!(clean_skin_id_strict("COM1"), None);
        assert_eq!(clean_skin_id_strict("   "), None);
    }
}
