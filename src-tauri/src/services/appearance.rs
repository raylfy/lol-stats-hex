use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, OnceLock};
use std::thread;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::error::{AppError, AppResult};
use super::stats::cache_db_path;

const WE_APP_ID: &str = "431960";
const MAX_SCAN_ITEMS: usize = 500;
const MAX_PROJECT_JSON_BYTES: u64 = 512 * 1024;
const MAX_SKIN_JSON_BYTES: usize = 512 * 1024;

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

static MEDIA_SERVER: OnceLock<MediaServerState> = OnceLock::new();
static MEDIA_REGISTRY: LazyLock<Mutex<HashMap<String, PathBuf>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn ensure_media_server() -> &'static MediaServerState {
    MEDIA_SERVER.get_or_init(|| {
        let token = format!("{:016x}", {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let pid = std::process::id() as u128;
            ((now ^ (pid << 48)) & u64::MAX as u128) as u64
        });

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind wallpaper media server");
        let port = listener.local_addr().map(|a| a.port()).unwrap_or(0);
        let token_clone = token.clone();

        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let expected = token_clone.clone();
                thread::spawn(move || {
                    let _ = handle_media_connection(stream, &expected);
                });
            }
        });

        MediaServerState {
            base_url: format!("http://127.0.0.1:{port}"),
            token,
        }
    })
}

fn register_media_path(path: &Path) -> Option<String> {
    let canonical = fs::canonicalize(path).ok()?;
    if !canonical.is_file() {
        return None;
    }
    let key = format!("{:x}", md5::compute(canonical.to_string_lossy().as_bytes()));
    if let Ok(mut reg) = MEDIA_REGISTRY.lock() {
        reg.insert(key.clone(), canonical);
    }
    let srv = ensure_media_server();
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

fn handle_media_connection(mut stream: TcpStream, expected_token: &str) -> std::io::Result<()> {
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line)? == 0 {
        return Ok(());
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    if method != "GET" && method != "HEAD" {
        let _ = stream.write_all(b"HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\n\r\n");
        return Ok(());
    }

    let mut range_header: Option<String> = None;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            if k.eq_ignore_ascii_case("range") {
                range_header = Some(v.trim().to_string());
            }
        }
    }

    let (path_part, query_part) = target.split_once('?').unwrap_or((target, ""));
    let token_ok = query_part
        .split('&')
        .any(|kv| kv == format!("t={expected_token}"));
    let key = path_part.strip_prefix("/file/").unwrap_or("");
    if !token_ok || key.is_empty() {
        let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
        return Ok(());
    }

    let file_path = MEDIA_REGISTRY
        .lock()
        .ok()
        .and_then(|reg| reg.get(key).cloned());
    let Some(file_path) = file_path else {
        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
        return Ok(());
    };

    let mut file = match File::open(&file_path) {
        Ok(f) => f,
        Err(_) => {
            let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
            return Ok(());
        }
    };
    let total_len = file.metadata()?.len();
    let mime = mime_for_path(&file_path);

    let (status_line, start, end) = if let Some(ref rh) = range_header {
        if let Some(spec) = rh.strip_prefix("bytes=") {
            let first_range = spec.split(',').next().unwrap_or("").trim();
            let (s_str, e_str) = first_range.split_once('-').unwrap_or(("", ""));
            let start = s_str.parse::<u64>().unwrap_or(0);
            let end = if e_str.is_empty() {
                total_len.saturating_sub(1)
            } else {
                e_str
                    .parse::<u64>()
                    .unwrap_or(total_len.saturating_sub(1))
                    .min(total_len.saturating_sub(1))
            };
            if start <= end && start < total_len {
                ("HTTP/1.1 206 Partial Content", start, end)
            } else {
                ("HTTP/1.1 200 OK", 0, total_len.saturating_sub(1))
            }
        } else {
            ("HTTP/1.1 200 OK", 0, total_len.saturating_sub(1))
        }
    } else {
        ("HTTP/1.1 200 OK", 0, total_len.saturating_sub(1))
    };

    let content_len = if total_len == 0 { 0 } else { end - start + 1 };
    let mut headers = format!(
        "{status_line}\r\nContent-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Length: {content_len}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: private, max-age=3600\r\nConnection: close\r\n"
    );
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
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("reg.exe")
        .args(["query", r"HKCU\Software\Valve\Steam", "/v", "SteamPath"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines() {
        let trimmed = line.trim();
        if let Some(pos) = trimmed.find("REG_SZ") {
            let val = trimmed[pos + "REG_SZ".len()..].trim();
            if !val.is_empty() {
                return Some(val.replace('/', "\\"));
            }
        }
    }
    None
}

#[cfg(not(target_os = "windows"))]
fn query_steam_registry_path() -> Option<String> {
    None
}

fn parse_vdf_library_paths(vdf_text: &str) -> (Vec<PathBuf>, Vec<PathBuf>) {
    let mut matched = Vec::new();
    let mut all = Vec::new();
    let mut current_path: Option<String> = None;
    let mut current_has_we = false;

    for line in vdf_text.lines() {
        let trimmed = line.trim();
        if trimmed == "}" {
            if let Some(p) = current_path.take() {
                let pb = PathBuf::from(p.replace("\\\\", "\\").replace('/', "\\"));
                if current_has_we {
                    matched.push(pb.clone());
                }
                all.push(pb);
            }
            current_has_we = false;
            continue;
        }

        let tokens: Vec<&str> = trimmed
            .split('"')
            .enumerate()
            .filter_map(|(i, s)| if i % 2 == 1 { Some(s) } else { None })
            .collect();
        if tokens.len() >= 2 {
            if tokens[0].eq_ignore_ascii_case("path") {
                if let Some(prev) = current_path.take() {
                    let pb = PathBuf::from(prev.replace("\\\\", "\\").replace('/', "\\"));
                    if current_has_we {
                        matched.push(pb.clone());
                    }
                    all.push(pb);
                    current_has_we = false;
                }
                current_path = Some(tokens[1].to_string());
            } else if tokens[0] == WE_APP_ID {
                current_has_we = true;
            }
        }
    }
    if let Some(p) = current_path {
        let pb = PathBuf::from(p.replace("\\\\", "\\").replace('/', "\\"));
        if current_has_we {
            matched.push(pb.clone());
        }
        all.push(pb);
    }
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
    let srv = ensure_media_server();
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
        media_base_url: srv.base_url.clone(),
    }
}

pub fn register_wallpaper_file(file_path: &str) -> AppResult<RegisteredWallpaperMedia> {
    let trimmed = file_path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("请输入有效的壁纸文件路径".to_string()));
    }
    let path = PathBuf::from(trimmed);
    if !path.is_file() {
        return Err(AppError::InvalidInput("未找到该壁纸文件".to_string()));
    }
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

fn sanitize_skin_id(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(64)
        .collect();
    if cleaned.is_empty() {
        format!("custom-skin-{}", chrono::Local::now().timestamp())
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
    fs::write(&file_path, formatted.as_bytes())?;

    Ok(CustomSkinFileEntry {
        id,
        file_path: file_path.to_string_lossy().to_string(),
        raw_json: formatted,
    })
}

pub fn delete_custom_skin(id: &str) -> AppResult<bool> {
    let clean_id = sanitize_skin_id(id);
    let dir = skins_dir_path()?;
    let target = dir.join(format!("{clean_id}.json"));
    if target.is_file() {
        fs::remove_file(target)?;
        return Ok(true);
    }
    Ok(false)
}
