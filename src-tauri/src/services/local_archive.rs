use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::LazyLock;
use std::time::Duration;

use base64::Engine;
use futures::stream::{self, StreamExt};
use reqwest::header::CONTENT_TYPE;
use rusqlite::{params, OptionalExtension};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

use super::error::{AppError, AppResult};
use super::lcu::game_asset_entry_from_value;
use super::models::{
    AramHexCacheCandidate, ChampionSummaryItem, Game, GameAssetBundle, GameAssetEntry,
    LocalArchiveBackupResult, LocalArchiveImportResult, LocalArchiveStatus, LocalProfileSummary,
    PlayerStatsResponse, SummonerInfo,
};
use super::sgp::parse_raw_sgp_game_value;
use super::stats::{
    analyze_games, cache_db_path, clear_in_memory_stats_cache, invalidate_db_stats_cache,
    normalize_depth, normalize_puuid, open_cache_db, read_db_cached_games, store_db_cached_games,
    unix_time_ms, StatsCacheKey,
};

const DEFAULT_OFFLINE_SERVER_ID: &str = "TENCENT_HN1";
const CDRAGON_ZH_V1_BASE: &str =
    "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1";
const CDRAGON_DEFAULT_BASE: &str =
    "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default";

pub fn upsert_local_profile(sgp_server_id: &str, summoner: &SummonerInfo, is_self: bool) {
    let puuid = normalize_puuid(&summoner.puuid);
    if puuid.is_empty() {
        return;
    }
    let Some(conn) = open_cache_db() else {
        return;
    };
    let mut normalized_summoner = summoner.clone();
    normalized_summoner.puuid = puuid.clone();
    let Ok(summoner_json) = serde_json::to_string(&normalized_summoner) else {
        return;
    };
    let now_ms = unix_time_ms();
    let server_id = normalized_server(Some(sgp_server_id));
    let _ = conn.execute(
        r#"
        INSERT INTO local_profiles (
            sgp_server_id,
            puuid,
            game_name,
            tag_line,
            display_name,
            profile_icon_id,
            summoner_level,
            is_self,
            last_seen_ms,
            summoner_json
        )
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        ON CONFLICT(sgp_server_id, puuid) DO UPDATE SET
            game_name = CASE WHEN excluded.game_name <> '' THEN excluded.game_name ELSE local_profiles.game_name END,
            tag_line = CASE WHEN excluded.tag_line <> '' THEN excluded.tag_line ELSE local_profiles.tag_line END,
            display_name = CASE WHEN excluded.display_name <> '' THEN excluded.display_name ELSE local_profiles.display_name END,
            profile_icon_id = CASE WHEN excluded.profile_icon_id > 0 THEN excluded.profile_icon_id ELSE local_profiles.profile_icon_id END,
            summoner_level = CASE WHEN excluded.summoner_level > 0 THEN excluded.summoner_level ELSE local_profiles.summoner_level END,
            is_self = MAX(local_profiles.is_self, excluded.is_self),
            last_seen_ms = excluded.last_seen_ms,
            summoner_json = excluded.summoner_json
        "#,
        params![
            server_id,
            &puuid,
            summoner.game_name.trim(),
            summoner.tag_line.trim(),
            summoner.display_name.trim(),
            summoner.profile_icon_id as i64,
            summoner.summoner_level as i64,
            i64::from(is_self),
            now_ms,
            summoner_json
        ],
    );
}

pub fn delete_local_profile(puuid: &str, sgp_server_id: Option<&str>) -> AppResult<usize> {
    let puuid = normalize_puuid(puuid);
    if puuid.is_empty() {
        return Err(AppError::InvalidInput("缺少玩家 PUUID".to_string()));
    }
    let mut conn = open_cache_db()
        .ok_or_else(|| AppError::LcuUnavailable("无法打开本地战绩数据库".to_string()))?;
    let server = sgp_server_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_uppercase());

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::LcuUnavailable(format!("开启删除存档事务失败：{err}")))?;

    let deleted_links: usize = if let Some(ref srv) = server {
        let count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM player_match_index WHERE sgp_server_id = ?1 AND lower(puuid) = ?2",
                params![srv, &puuid],
                |row| row.get(0),
            )
            .map_err(|err| AppError::LcuUnavailable(format!("统计玩家存档对局失败：{err}")))?;
        tx.execute(
            "DELETE FROM local_profiles WHERE sgp_server_id = ?1 AND lower(puuid) = ?2",
            params![srv, &puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除玩家档案失败：{err}")))?;
        tx.execute(
            "DELETE FROM player_match_index WHERE sgp_server_id = ?1 AND lower(puuid) = ?2",
            params![srv, &puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除玩家对局索引失败：{err}")))?;
        tx.execute(
            "DELETE FROM stats_cache WHERE sgp_server_id = ?1 AND lower(puuid) = ?2",
            params![srv, &puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除玩家统计缓存失败：{err}")))?;
        tx.execute(
            "DELETE FROM quick_player_cache WHERE sgp_server_id = ?1 AND lower(puuid) = ?2",
            params![srv, &puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除快捷玩家缓存失败：{err}")))?;
        tx.execute(
            "DELETE FROM quick_match_cache WHERE sgp_server_id = ?1 AND lower(puuid) = ?2",
            params![srv, &puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除快捷对局缓存失败：{err}")))?;
        tx.execute(
            "DELETE FROM player_elo_cache WHERE sgp_server_id = ?1 AND lower(puuid) = ?2",
            params![srv, &puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除玩家 ELO 缓存失败：{err}")))?;
        count.max(0) as usize
    } else {
        let count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM player_match_index WHERE lower(puuid) = ?1",
                params![&puuid],
                |row| row.get(0),
            )
            .map_err(|err| AppError::LcuUnavailable(format!("统计玩家存档对局失败：{err}")))?;
        tx.execute(
            "DELETE FROM local_profiles WHERE lower(puuid) = ?1",
            params![&puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除玩家档案失败：{err}")))?;
        tx.execute(
            "DELETE FROM player_match_index WHERE lower(puuid) = ?1",
            params![&puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除玩家对局索引失败：{err}")))?;
        tx.execute(
            "DELETE FROM stats_cache WHERE lower(puuid) = ?1",
            params![&puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除玩家统计缓存失败：{err}")))?;
        tx.execute(
            "DELETE FROM quick_player_cache WHERE lower(puuid) = ?1",
            params![&puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除快捷玩家缓存失败：{err}")))?;
        tx.execute(
            "DELETE FROM quick_match_cache WHERE lower(puuid) = ?1",
            params![&puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除快捷对局缓存失败：{err}")))?;
        tx.execute(
            "DELETE FROM player_elo_cache WHERE lower(puuid) = ?1",
            params![&puuid],
        )
        .map_err(|err| AppError::LcuUnavailable(format!("删除玩家 ELO 缓存失败：{err}")))?;
        count.max(0) as usize
    };

    // 清理不再被任何已存档角色引用的孤立对局记录
    tx.execute(
        r#"
        DELETE FROM match_cache
        WHERE NOT EXISTS (
            SELECT 1 FROM player_match_index i
            WHERE i.sgp_server_id = match_cache.sgp_server_id
              AND i.game_id = match_cache.game_id
        )
        "#,
        [],
    )
    .map_err(|err| AppError::LcuUnavailable(format!("清理孤立对局缓存失败：{err}")))?;

    tx.commit()
        .map_err(|err| AppError::LcuUnavailable(format!("提交删除存档事务失败：{err}")))?;

    let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
    clear_in_memory_stats_cache();
    Ok(deleted_links)
}

pub fn list_local_profiles() -> Vec<LocalProfileSummary> {
    let Some(conn) = open_cache_db() else {
        return Vec::new();
    };
    let Ok(mut stmt) = conn.prepare(
        r#"
        SELECT
            p.sgp_server_id,
            p.puuid,
            p.is_self,
            p.last_seen_ms,
            p.summoner_json,
            COUNT(i.game_id) AS total_games,
            SUM(CASE WHEN i.queue_id = 2400 THEN 1 ELSE 0 END) AS hex_games,
            COALESCE(MAX(i.game_creation), 0) AS last_played_at
        FROM local_profiles p
        LEFT JOIN player_match_index i
          ON i.sgp_server_id = p.sgp_server_id
         AND i.puuid = p.puuid
        GROUP BY p.sgp_server_id, p.puuid
        ORDER BY p.is_self DESC, total_games DESC, p.last_seen_ms DESC
        "#,
    ) else {
        return Vec::new();
    };

    let Ok(rows) = stmt.query_map([], |row| {
        let sgp_server_id: String = row.get(0)?;
        let puuid: String = row.get(1)?;
        let is_self: i64 = row.get(2)?;
        let last_seen_ms: i64 = row.get(3)?;
        let summoner_json: String = row.get(4)?;
        let total_games: i64 = row.get(5)?;
        let hex_games: Option<i64> = row.get(6)?;
        let last_played_at: i64 = row.get(7)?;
        Ok((
            sgp_server_id,
            puuid,
            is_self != 0,
            last_seen_ms,
            summoner_json,
            total_games.max(0) as usize,
            hex_games.unwrap_or(0).max(0) as usize,
            last_played_at,
        ))
    }) else {
        return Vec::new();
    };

    rows.filter_map(|row| row.ok())
        .filter_map(
            |(
                sgp_server_id,
                puuid,
                is_self,
                last_seen_ms,
                summoner_json,
                total_games,
                hex_games,
                last_played_at,
            )| {
                let summoner = serde_json::from_str::<SummonerInfo>(&summoner_json).ok()?;
                Some(LocalProfileSummary {
                    sgp_server_id,
                    puuid,
                    summoner,
                    is_self,
                    total_games,
                    hex_games,
                    last_played_at,
                    last_seen_ms,
                })
            },
        )
        .collect()
}

pub fn load_local_archive_stats(
    puuid: &str,
    sgp_server_id: Option<&str>,
    depth: usize,
) -> AppResult<PlayerStatsResponse> {
    let depth = normalize_depth(depth);
    let puuid = normalize_puuid(puuid);
    if puuid.is_empty() {
        return Err(AppError::InvalidInput("缺少玩家 PUUID".to_string()));
    }

    let profiles = list_local_profiles();
    let matched_profile = profiles.iter().find(|profile| {
        profile.puuid.eq_ignore_ascii_case(&puuid)
            && sgp_server_id
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| profile.sgp_server_id.eq_ignore_ascii_case(s))
                .unwrap_or(true)
    });

    let resolved_server = matched_profile
        .map(|profile| profile.sgp_server_id.clone())
        .or_else(|| {
            sgp_server_id
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_ascii_uppercase())
        })
        .or_else(|| resolve_server_from_index(&puuid))
        .unwrap_or_else(|| DEFAULT_OFFLINE_SERVER_ID.to_string());

    let key = StatsCacheKey {
        sgp_server_id: resolved_server,
        puuid: matched_profile
            .map(|profile| normalize_puuid(&profile.puuid))
            .unwrap_or(puuid),
        depth,
    };

    let games = read_db_cached_games(&key, depth).unwrap_or_default();
    if games.is_empty() {
        return Err(AppError::SgpUnavailable(
            "本地存档中暂无该玩家的已保存对局".to_string(),
        ));
    }

    let summoner = matched_profile
        .map(|profile| profile.summoner.clone())
        .unwrap_or_else(|| summoner_from_games(&games, &key.puuid));

    Ok(analyze_games(summoner, depth, games))
}

pub fn load_default_offline_self_stats(depth: usize) -> AppResult<PlayerStatsResponse> {
    let profiles = list_local_profiles();
    let target = profiles
        .iter()
        .find(|profile| profile.is_self && profile.total_games > 0)
        .or_else(|| profiles.iter().find(|profile| profile.total_games > 0))
        .ok_or_else(|| {
            AppError::LcuUnavailable(
                "未检测到英雄联盟客户端，且本地尚无已存档对局（请先登录客户端同步一次，或在设置中导入海斗缓存）"
                    .to_string(),
            )
        })?;

    load_local_archive_stats(&target.puuid, Some(&target.sgp_server_id), depth)
}

pub fn find_local_profile_by_query(
    query: &str,
    sgp_server_id: Option<&str>,
) -> Option<LocalProfileSummary> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return None;
    }
    let server_filter = sgp_server_id
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("ALL"));

    let profiles = list_local_profiles();
    profiles.into_iter().find(|profile| {
        if let Some(server) = server_filter {
            if !profile.sgp_server_id.eq_ignore_ascii_case(server) {
                return false;
            }
        }
        if profile.puuid.to_lowercase() == q {
            return true;
        }
        let full_riot = if !profile.summoner.tag_line.is_empty() {
            format!("{}#{}", profile.summoner.game_name, profile.summoner.tag_line).to_lowercase()
        } else {
            profile.summoner.game_name.to_lowercase()
        };
        full_riot == q
            || profile.summoner.game_name.to_lowercase() == q
            || profile.summoner.display_name.to_lowercase() == q
    })
}

pub fn read_offline_static_cache<T: DeserializeOwned>(key: &str) -> Option<T> {
    let conn = open_cache_db()?;
    let payload: String = conn
        .query_row(
            "SELECT payload_json FROM offline_static_cache WHERE key = ?1 LIMIT 1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .ok()??;
    serde_json::from_str::<T>(&payload).ok()
}

pub fn write_offline_static_cache<T: Serialize>(key: &str, value: &T) {
    let Some(conn) = open_cache_db() else {
        return;
    };
    let Ok(payload) = serde_json::to_string(value) else {
        return;
    };
    let _ = conn.execute(
        r#"
        INSERT INTO offline_static_cache (key, stored_at_ms, payload_json)
        VALUES (?1, ?2, ?3)
        ON CONFLICT(key) DO UPDATE SET
            stored_at_ms = excluded.stored_at_ms,
            payload_json = excluded.payload_json
        "#,
        params![key, unix_time_ms(), payload],
    );
}

pub fn read_offline_assets(paths: &[String]) -> HashMap<String, String> {
    let mut result = HashMap::new();
    if paths.is_empty() {
        return result;
    }
    let Some(conn) = open_cache_db() else {
        return result;
    };
    let Ok(mut stmt) = conn.prepare(
        "SELECT data_url FROM offline_asset_cache WHERE asset_path = ?1 LIMIT 1",
    ) else {
        return result;
    };
    for path in paths {
        if let Ok(Some(data_url)) = stmt
            .query_row(params![path], |row| row.get::<_, String>(0))
            .optional()
        {
            if !data_url.is_empty() {
                result.insert(path.clone(), data_url);
            }
        }
    }
    result
}

pub fn write_offline_assets(assets: &HashMap<String, String>) {
    if assets.is_empty() {
        return;
    }
    let Some(mut conn) = open_cache_db() else {
        return;
    };
    let Ok(tx) = conn.transaction() else {
        return;
    };
    let now_ms = unix_time_ms();
    for (path, data_url) in assets {
        if path.is_empty() || data_url.is_empty() {
            continue;
        }
        let _ = tx.execute(
            r#"
            INSERT INTO offline_asset_cache (asset_path, stored_at_ms, data_url)
            VALUES (?1, ?2, ?3)
            ON CONFLICT(asset_path) DO UPDATE SET
                stored_at_ms = excluded.stored_at_ms,
                data_url = excluded.data_url
            "#,
            params![path, now_ms, data_url],
        );
    }
    let _ = tx.commit();
}

pub fn local_archive_status() -> LocalArchiveStatus {
    let db_path_buf = cache_db_path();
    let db_path = db_path_buf
        .as_ref()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let db_size_bytes = db_path_buf
        .as_ref()
        .and_then(|p| fs::metadata(p).ok())
        .map(|m| m.len())
        .unwrap_or(0);

    let Some(conn) = open_cache_db() else {
        return LocalArchiveStatus {
            db_path,
            db_size_bytes,
            total_matches: 0,
            profile_count: 0,
            cached_assets_count: 0,
            has_static_cache: false,
        };
    };

    let total_matches = count_table(&conn, "match_cache");
    let profile_count = count_table(&conn, "local_profiles");
    let cached_assets_count = count_table(&conn, "offline_asset_cache");
    let has_static_cache = count_table(&conn, "offline_static_cache") >= 2;

    LocalArchiveStatus {
        db_path,
        db_size_bytes,
        total_matches,
        profile_count,
        cached_assets_count,
        has_static_cache,
    }
}

pub fn discover_aramhex_caches() -> Vec<AramHexCacheCandidate> {
    let mut dirs = Vec::<PathBuf>::new();
    if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(PathBuf::from(local_app_data).join("AramHexAnnual").join("cache"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        dirs.push(cwd.join(".cache"));
        if let Some(parent) = cwd.parent() {
            dirs.push(parent.join("aramhex-annual-main").join(".cache"));
        }
    }

    let mut seen = HashMap::<String, AramHexCacheCandidate>::new();
    for dir in dirs {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !file_name.starts_with("sgp-cache-") || !file_name.ends_with(".json") {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            let path_str = path.to_string_lossy().to_string();
            seen.insert(
                path_str.clone(),
                AramHexCacheCandidate {
                    path: path_str,
                    file_name: file_name.to_string(),
                    size_bytes: meta.len(),
                    modified_ms,
                },
            );
        }
    }

    let mut list = seen.into_values().collect::<Vec<_>>();
    list.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms).then_with(|| b.size_bytes.cmp(&a.size_bytes)));
    list
}

pub fn import_aramhex_cache(
    file_path: &str,
    puuid_hint: Option<&str>,
    game_name_hint: Option<&str>,
    tag_line_hint: Option<&str>,
    sgp_server_id: Option<&str>,
) -> AppResult<LocalArchiveImportResult> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("请输入有效的海斗缓存文件路径".to_string()));
    }
    let raw_text = fs::read_to_string(trimmed)
        .map_err(|err| AppError::InvalidInput(format!("无法读取缓存文件：{err}")))?;
    import_aramhex_cache_from_text(
        trimmed,
        &raw_text,
        puuid_hint,
        game_name_hint,
        tag_line_hint,
        sgp_server_id,
    )
}

fn import_aramhex_cache_from_text(
    source_path: &str,
    raw_text: &str,
    puuid_hint: Option<&str>,
    game_name_hint: Option<&str>,
    tag_line_hint: Option<&str>,
    sgp_server_id: Option<&str>,
) -> AppResult<LocalArchiveImportResult> {
    let parsed: Value = serde_json::from_str(raw_text)
        .map_err(|err| AppError::InvalidInput(format!("缓存 JSON 解析失败：{err}")))?;

    let raw_games = if let Some(arr) = parsed.as_array() {
        arr.as_slice()
    } else if let Some(arr) = parsed.get("games").and_then(Value::as_array) {
        arr.as_slice()
    } else {
        return Err(AppError::InvalidInput(
            "缓存文件格式不支持（需要 JSON 数组或包含 games 数组的对象）".to_string(),
        ));
    };

    let mut games = Vec::<Game>::new();
    for item in raw_games {
        if let Some(game) = parse_raw_sgp_game_value(item) {
            games.push(game);
        }
    }
    if games.is_empty() {
        return Err(AppError::InvalidInput(
            "缓存文件中未解析出有效对局记录".to_string(),
        ));
    }

    let owner_puuid = puuid_hint
        .map(normalize_puuid)
        .filter(|s| !s.is_empty())
        .or_else(|| infer_owner_puuid(&games))
        .ok_or_else(|| AppError::InvalidInput("无法从缓存中识别玩家 PUUID".to_string()))?;

    let mut summoner = summoner_from_games(&games, &owner_puuid);
    summoner.puuid = owner_puuid.clone();
    if let Some(name) = game_name_hint.map(str::trim).filter(|s| !s.is_empty()) {
        summoner.game_name = name.to_string();
    }
    if let Some(tag) = tag_line_hint.map(str::trim).filter(|s| !s.is_empty()) {
        summoner.tag_line = tag.to_string();
    }
    if summoner.display_name.is_empty() && !summoner.game_name.is_empty() {
        summoner.display_name = if summoner.tag_line.is_empty() {
            summoner.game_name.clone()
        } else {
            format!("{}#{}", summoner.game_name, summoner.tag_line)
        };
    }

    let inferred_server = infer_server_id_from_cache(&parsed, raw_games);
    let server_id = normalized_server(sgp_server_id.or(inferred_server.as_deref()));
    let key = StatsCacheKey {
        sgp_server_id: server_id.clone(),
        puuid: owner_puuid.clone(),
        depth: normalize_depth(games.len()),
    };

    let stored = store_db_cached_games(&key, &games);
    upsert_local_profile(&server_id, &summoner, true);
    invalidate_db_stats_cache(Some(&server_id), Some(&owner_puuid));
    clear_in_memory_stats_cache();

    Ok(LocalArchiveImportResult {
        imported_games: games.len(),
        total_archived_games: stored.available,
        puuid: owner_puuid,
        sgp_server_id: server_id,
        source_path: source_path.to_string(),
    })
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalArchiveBackupFile {
    format: String,
    exported_at_ms: i64,
    profiles: Vec<LocalProfileSummary>,
    matches: Vec<LocalArchiveBackupMatch>,
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalArchiveBackupMatch {
    sgp_server_id: String,
    game: Game,
}

pub fn export_local_archive_backup() -> AppResult<LocalArchiveBackupResult> {
    let conn = open_cache_db()
        .ok_or_else(|| AppError::LcuUnavailable("无法打开本地战绩数据库".to_string()))?;
    let profiles = list_local_profiles();
    let mut stmt = conn
        .prepare("SELECT sgp_server_id, game_json FROM match_cache ORDER BY game_creation DESC")
        .map_err(|err| AppError::LcuUnavailable(format!("读取本地存档失败：{err}")))?;
    let rows = stmt
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|err| AppError::LcuUnavailable(format!("读取本地存档失败：{err}")))?;

    let mut matches = Vec::<LocalArchiveBackupMatch>::new();
    let mut skipped_corrupt = 0usize;
    for row in rows.flatten() {
        match serde_json::from_str::<Game>(&row.1) {
            Ok(game) => matches.push(LocalArchiveBackupMatch {
                sgp_server_id: row.0,
                game,
            }),
            Err(_) => skipped_corrupt += 1,
        }
    }
    if skipped_corrupt > 0 {
        tracing::warn!(skipped_corrupt, "导出本地存档备份时跳过损坏的对局记录");
    }

    let db_path = cache_db_path()
        .ok_or_else(|| AppError::LcuUnavailable("无法定位本地数据目录".to_string()))?;
    let backup_dir = db_path
        .parent()
        .unwrap_or_else(|| std::path::Path::new("."))
        .join("backups");
    fs::create_dir_all(&backup_dir)?;

    let ts = chrono::Local::now().format("%Y%m%d-%H%M%S-%3f");
    let dest = backup_dir.join(format!("lol-stats-archive-{ts}.json"));
    let temp = backup_dir.join(format!("lol-stats-archive-{ts}.tmp.json"));
    let match_count = matches.len();
    let profile_count = profiles.len();
    let payload = LocalArchiveBackupFile {
        format: "lol-stats-archive-v1".to_string(),
        exported_at_ms: unix_time_ms(),
        profiles,
        matches,
    };
    let serialized = serde_json::to_string(&payload)
        .map_err(|err| AppError::LcuUnavailable(format!("序列化备份失败：{err}")))?;
    if let Err(err) = fs::write(&temp, serialized.as_bytes()).and_then(|()| fs::rename(&temp, &dest))
    {
        let _ = fs::remove_file(&temp);
        return Err(err.into());
    }
    let size_bytes = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);

    Ok(LocalArchiveBackupResult {
        file_path: dest.to_string_lossy().to_string(),
        match_count,
        profile_count,
        size_bytes,
    })
}

pub fn import_local_archive_backup(file_path: &str) -> AppResult<LocalArchiveImportResult> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("请输入有效的备份文件路径".to_string()));
    }
    let raw_text = fs::read_to_string(trimmed)
        .map_err(|err| AppError::InvalidInput(format!("无法读取备份文件：{err}")))?;

    if let Ok(backup) = serde_json::from_str::<LocalArchiveBackupFile>(&raw_text) {
        if backup.format == "lol-stats-archive-v1" {
            let mut by_server = HashMap::<String, Vec<Game>>::new();
            for item in backup.matches {
                by_server
                    .entry(normalized_server(Some(&item.sgp_server_id)))
                    .or_default()
                    .push(item.game);
            }
            let mut total_imported = 0usize;
            for profile in &backup.profiles {
                upsert_local_profile(&profile.sgp_server_id, &profile.summoner, profile.is_self);
            }
            let mut last_puuid = String::new();
            let mut last_server = DEFAULT_OFFLINE_SERVER_ID.to_string();
            let mut last_available = 0usize;
            for (server_id, games) in by_server {
                total_imported += games.len();
                let mut per_puuid_indices = HashMap::<String, Vec<usize>>::new();
                for (index, game) in games.iter().enumerate() {
                    for ident in &game.participant_identities {
                        let p = normalize_puuid(&ident.player.puuid);
                        if !p.is_empty() {
                            per_puuid_indices.entry(p).or_default().push(index);
                        }
                    }
                }
                let mut server_had_profile = false;
                for profile in backup
                    .profiles
                    .iter()
                    .filter(|p| normalized_server(Some(&p.sgp_server_id)) == server_id)
                {
                    let profile_puuid = normalize_puuid(&profile.puuid);
                    if let Some(indices) = per_puuid_indices.get(&profile_puuid) {
                        let pgames: Vec<Game> = indices.iter().map(|&idx| games[idx].clone()).collect();
                        let key = StatsCacheKey {
                            sgp_server_id: server_id.clone(),
                            puuid: profile_puuid.clone(),
                            depth: normalize_depth(pgames.len()),
                        };
                        let stored = store_db_cached_games(&key, &pgames);
                        server_had_profile = true;
                        if profile.is_self || last_puuid.is_empty() {
                            last_puuid = profile_puuid;
                            last_server = server_id.clone();
                            last_available = stored.available;
                        }
                    }
                }
                if !server_had_profile {
                    if let Some(inferred) = infer_owner_puuid(&games) {
                        let key = StatsCacheKey {
                            sgp_server_id: server_id.clone(),
                            puuid: inferred.clone(),
                            depth: normalize_depth(games.len()),
                        };
                        let stored = store_db_cached_games(&key, &games);
                        let summoner = summoner_from_games(&games, &inferred);
                        upsert_local_profile(&server_id, &summoner, true);
                        if last_puuid.is_empty() {
                            last_puuid = inferred;
                            last_server = server_id;
                            last_available = stored.available;
                        }
                    }
                }
            }
            invalidate_db_stats_cache(None, None);
            clear_in_memory_stats_cache();
            return Ok(LocalArchiveImportResult {
                imported_games: total_imported,
                total_archived_games: last_available,
                puuid: last_puuid,
                sgp_server_id: last_server,
                source_path: trimmed.to_string(),
            });
        }
    }

    import_aramhex_cache_from_text(trimmed, &raw_text, None, None, None, None)
}

pub fn local_archive_dir_path() -> AppResult<String> {
    let db_path = cache_db_path()
        .ok_or_else(|| AppError::LcuUnavailable("无法定位本地数据目录".to_string()))?;
    let dir = db_path
        .parent()
        .unwrap_or_else(|| std::path::Path::new("."));
    fs::create_dir_all(dir)?;
    Ok(dir.to_string_lossy().to_string())
}

pub fn clear_local_match_archive() -> AppResult<usize> {
    let mut conn = open_cache_db()
        .ok_or_else(|| AppError::LcuUnavailable("无法打开本地战绩数据库".to_string()))?;
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::LcuUnavailable(format!("开启清空存档事务失败：{err}")))?;
    let deleted = count_table(&tx, "match_cache");
    tx.execute_batch(
        r#"
        DELETE FROM match_cache;
        DELETE FROM player_match_index;
        DELETE FROM stats_cache;
        DELETE FROM quick_player_cache;
        DELETE FROM quick_match_cache;
        DELETE FROM player_elo_cache;
        DELETE FROM local_profiles;
        "#,
    )
    .map_err(|err| AppError::LcuUnavailable(format!("清空本地存档失败：{err}")))?;
    tx.commit()
        .map_err(|err| AppError::LcuUnavailable(format!("提交清空存档事务失败：{err}")))?;
    let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
    clear_in_memory_stats_cache();
    Ok(deleted)
}

fn normalized_server(server_id: Option<&str>) -> String {
    server_id
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("ALL"))
        .map(|s| s.to_ascii_uppercase())
        .unwrap_or_else(|| DEFAULT_OFFLINE_SERVER_ID.to_string())
}

fn count_table(conn: &rusqlite::Connection, table: &str) -> usize {
    let sql = format!("SELECT COUNT(*) FROM {table}");
    conn.query_row(&sql, [], |row| row.get::<_, i64>(0))
        .unwrap_or(0)
        .max(0) as usize
}

fn resolve_server_from_index(puuid: &str) -> Option<String> {
    let conn = open_cache_db()?;
    let normalized = normalize_puuid(puuid);
    conn.query_row(
        "SELECT sgp_server_id FROM player_match_index WHERE puuid = ?1 GROUP BY sgp_server_id ORDER BY COUNT(*) DESC LIMIT 1",
        params![normalized],
        |row| row.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
}

fn infer_owner_puuid(games: &[Game]) -> Option<String> {
    let mut freq = HashMap::<String, usize>::new();
    for game in games {
        for ident in &game.participant_identities {
            let p = normalize_puuid(&ident.player.puuid);
            if !p.is_empty() {
                *freq.entry(p).or_insert(0) += 1;
            }
        }
    }
    freq.into_iter()
        .max_by_key(|(_, count)| *count)
        .map(|(puuid, _)| puuid)
}

fn summoner_from_games(games: &[Game], puuid: &str) -> SummonerInfo {
    for game in games {
        for ident in &game.participant_identities {
            if ident.player.puuid.eq_ignore_ascii_case(puuid) {
                let gn = ident.player.game_name.trim().to_string();
                let tl = ident.player.tag_line.trim().to_string();
                let dn = if !ident.player.summoner_name.trim().is_empty() {
                    ident.player.summoner_name.trim().to_string()
                } else if !gn.is_empty() && !tl.is_empty() {
                    format!("{gn}#{tl}")
                } else {
                    gn.clone()
                };
                return SummonerInfo {
                    display_name: dn,
                    game_name: gn,
                    tag_line: tl,
                    puuid: puuid.to_string(),
                    ..Default::default()
                };
            }
        }
    }
    SummonerInfo {
        display_name: puuid.to_string(),
        puuid: puuid.to_string(),
        ..Default::default()
    }
}

fn is_tencent_platform(platform: &str) -> bool {
    let upper = platform.trim().to_ascii_uppercase();
    ["HN", "WT", "NJ", "TJ", "CQ", "GZ", "BGP", "EDU"]
        .iter()
        .any(|prefix| upper.starts_with(prefix))
}

fn format_platform_as_server_id(platform: &str, force_tencent: bool) -> Option<String> {
    let clean = platform.trim().to_ascii_uppercase();
    if clean.is_empty() {
        return None;
    }
    if clean.starts_with("TENCENT_") {
        return Some(clean);
    }
    if force_tencent || is_tencent_platform(&clean) {
        Some(format!("TENCENT_{clean}"))
    } else {
        Some(clean)
    }
}

pub(crate) fn infer_server_id_from_cache(parsed: &Value, raw_games: &[Value]) -> Option<String> {
    let base_url = parsed
        .get("base")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim();
    let is_tencent_host = base_url.to_ascii_lowercase().contains(".lol.qq.com");
    if !base_url.is_empty() {
        let host = base_url
            .strip_prefix("https://")
            .or_else(|| base_url.strip_prefix("http://"))
            .unwrap_or(base_url)
            .split('/')
            .next()
            .unwrap_or_default()
            .split(':')
            .next()
            .unwrap_or_default();
        if let Some(prefix) = host.to_ascii_lowercase().strip_suffix("-sgp.lol.qq.com") {
            if let Some(server_id) = format_platform_as_server_id(prefix, true) {
                return Some(server_id);
            }
        }
    }

    for item in raw_games.iter().take(5) {
        let game_obj = item.get("json").unwrap_or(item);
        if let Some(platform) = game_obj.get("platformId").and_then(Value::as_str) {
            if let Some(server_id) = format_platform_as_server_id(platform, is_tencent_host) {
                return Some(server_id);
            }
        }
    }

    None
}

pub(crate) fn cdragon_url_for_lcu_path(path: &str) -> Option<String> {
    let trimmed = path.trim();
    if trimmed
        .chars()
        .any(|ch| ch.is_control() || matches!(ch, '\\' | '?' | '#' | '%'))
    {
        return None;
    }
    let rel = trimmed.strip_prefix("/lol-game-data/assets/")?;
    let rel = rel.trim_start_matches('/');
    if rel.is_empty() || rel.split('/').any(|seg| seg.is_empty() || seg == "." || seg == "..") {
        return None;
    }
    Some(format!("{CDRAGON_DEFAULT_BASE}/{}", rel.to_ascii_lowercase()))
}

static CDRAGON_HTTP_CLIENT: LazyLock<Result<reqwest::Client, String>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("lol-stats-offline-archive/1.0")
        .build()
        .map_err(|error| error.to_string())
});

fn cdragon_http_client() -> AppResult<reqwest::Client> {
    CDRAGON_HTTP_CLIENT
        .as_ref()
        .cloned()
        .map_err(|error| AppError::LcuUnavailable(format!("初始化 CDragon HTTP 客户端失败：{error}")))
}

pub async fn fetch_cdragon_champions() -> AppResult<Vec<ChampionSummaryItem>> {
    let client = cdragon_http_client()?;
    let url = format!("{CDRAGON_ZH_V1_BASE}/champion-summary.json");
    let response = client.get(&url).send().await?;
    if !response.status().is_success() {
        return Err(AppError::LcuUnavailable(format!(
            "离线拉取英雄元数据失败：HTTP {}",
            response.status()
        )));
    }
    let champions: Vec<ChampionSummaryItem> = response.json().await?;
    let filtered: Vec<ChampionSummaryItem> = champions
        .into_iter()
        .filter(|champion| champion.id > 0)
        .collect();
    if !filtered.is_empty() {
        write_offline_static_cache("champions", &filtered);
    }
    Ok(filtered)
}

async fn fetch_cdragon_asset_entries(client: &reqwest::Client, file: &str) -> Vec<GameAssetEntry> {
    let url = format!("{CDRAGON_ZH_V1_BASE}/{file}");
    let Ok(response) = client.get(&url).send().await else {
        return Vec::new();
    };
    if !response.status().is_success() {
        return Vec::new();
    }
    let Ok(entries) = response.json::<Vec<Value>>().await else {
        return Vec::new();
    };
    entries
        .into_iter()
        .filter_map(game_asset_entry_from_value)
        .collect()
}

pub async fn fetch_cdragon_game_assets() -> AppResult<GameAssetBundle> {
    let client = cdragon_http_client()?;
    let (summoner_spells, items, mut perks, augments) = tokio::join!(
        fetch_cdragon_asset_entries(&client, "summoner-spells.json"),
        fetch_cdragon_asset_entries(&client, "items.json"),
        fetch_cdragon_asset_entries(&client, "perks.json"),
        fetch_cdragon_asset_entries(&client, "cherry-augments.json"),
    );

    if items.is_empty() && augments.is_empty() && summoner_spells.is_empty() {
        return Err(AppError::LcuUnavailable(
            "离线拉取装备与海克斯元数据失败".to_string(),
        ));
    }

    for augment in &augments {
        if !perks.iter().any(|perk| perk.id == augment.id) {
            perks.push(augment.clone());
        }
    }

    let bundle = GameAssetBundle {
        summoner_spells,
        items,
        perks,
        augments,
    };
    write_offline_static_cache("game_assets", &bundle);
    Ok(bundle)
}

async fn fetch_one_cdragon_asset(client: &reqwest::Client, path: &str) -> Option<String> {
    let url = cdragon_url_for_lcu_path(path)?;
    let response = client.get(&url).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(';').next().unwrap_or("image/png").trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "image/png".to_string());
    let bytes = response.bytes().await.ok()?;
    if bytes.is_empty() {
        return None;
    }
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some(format!("data:{content_type};base64,{encoded}"))
}

pub async fn fetch_cdragon_asset_data_url(path: &str) -> Option<String> {
    let client = cdragon_http_client().ok()?;
    let data_url = fetch_one_cdragon_asset(&client, path).await?;
    let mut map = HashMap::new();
    map.insert(path.to_string(), data_url.clone());
    write_offline_assets(&map);
    Some(data_url)
}

pub async fn fetch_cdragon_asset_data_urls(paths: &[String]) -> HashMap<String, String> {
    let Ok(client) = cdragon_http_client() else {
        return HashMap::new();
    };
    let fetched = stream::iter(paths.iter().cloned())
        .map(|path| {
            let client = client.clone();
            async move {
                let data_url = fetch_one_cdragon_asset(&client, &path).await?;
                Some((path, data_url))
            }
        })
        .buffer_unordered(8)
        .filter_map(|item| async move { item })
        .collect::<HashMap<String, String>>()
        .await;
    if !fetched.is_empty() {
        write_offline_assets(&fetched);
    }
    fetched
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::models::{Participant, ParticipantStats};
    use crate::services::stats::{is_afk_or_early_surrender, is_valid_current_recent_game};
    use serde_json::json;

    #[test]
    fn infer_server_id_from_tencent_base_and_platform() {
        let parsed = json!({
            "base": "https://tj100-sgp.lol.qq.com:21019",
            "games": []
        });
        assert_eq!(
            infer_server_id_from_cache(&parsed, &[]).as_deref(),
            Some("TENCENT_TJ100")
        );

        let raw_hn = vec![json!({ "json": { "platformId": "HN1" } })];
        assert_eq!(
            infer_server_id_from_cache(&json!({}), &raw_hn).as_deref(),
            Some("TENCENT_HN1")
        );

        let raw_na = vec![json!({ "json": { "platformId": "NA1" } })];
        assert_eq!(
            infer_server_id_from_cache(&json!({}), &raw_na).as_deref(),
            Some("NA1")
        );
    }

    #[test]
    fn cdragon_url_maps_lcu_asset_and_blocks_traversal() {
        assert_eq!(
            cdragon_url_for_lcu_path("/lol-game-data/assets/ASSETS/Items/Icons2D/3157.png")
                .as_deref(),
            Some("https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/assets/items/icons2d/3157.png")
        );
        assert_eq!(cdragon_url_for_lcu_path("/lol-game-data/assets/../secret.png"), None);
        assert_eq!(cdragon_url_for_lcu_path("/other/path.png"), None);
    }

    #[test]
    fn parse_raw_sgp_game_preserves_rich_hex_fields() {
        let raw: Value = serde_json::from_str(
            r#"{
                "json": {
                    "gameId": 123456789,
                    "gameCreation": 1760000000000,
                    "gameDuration": 960,
                    "gameMode": "KIWI",
                    "gameVersion": "16.24.123.456",
                    "queueId": 2400,
                    "participants": [{
                        "participantId": 1,
                        "puuid": "player-puuid-1",
                        "riotIdGameName": "Tester",
                        "riotIdTagline": "1234",
                        "teamId": 100,
                        "championId": 145,
                        "win": true,
                        "kills": 20,
                        "deaths": 5,
                        "assists": 18,
                        "totalDamageDealtToChampions": 65000,
                        "goldEarned": 18000,
                        "goldSpent": 17600,
                        "longestTimeSpentLiving": 420,
                        "totalTimeSpentDead": 85,
                        "timeCCingOthers": 34,
                        "totalHealsOnTeammates": 4500,
                        "totalDamageShieldedOnTeammates": 3200,
                        "damageDealtToBuildings": 5500,
                        "turretTakedowns": 3,
                        "allInPings": 4,
                        "assistMePings": 6,
                        "spell1Casts": 50,
                        "spell2Casts": 40,
                        "summoner1Casts": 5,
                        "gameEndedInSurrender": false,
                        "gameEndedInEarlySurrender": false,
                        "playerAugment1": 1001,
                        "challenges": {
                            "skillshotsHit": 72,
                            "skillshotsDodged": 64,
                            "survivedSingleDigitHpCount": 2
                        }
                    }]
                }
            }"#,
        )
        .expect("valid json");
        let game = parse_raw_sgp_game_value(&raw).expect("valid SGP game");
        assert_eq!(game.game_id, 123456789);
        assert_eq!(game.queue_id, 2400);
        let p = &game.participants[0].stats;
        assert_eq!(p.longest_time_spent_living, 420);
        assert_eq!(p.total_time_spent_dead, 85);
        assert_eq!(p.time_ccing_others, Some(34));
        assert_eq!(p.total_heals_on_teammates, Some(4500));
        assert_eq!(p.total_damage_shielded_on_teammates, 3200);
        assert_eq!(p.total_pings, 10);
        assert_eq!(p.total_spell_casts, 95);
        assert_eq!(p.skillshots_hit, 72);
        assert_eq!(p.skillshots_dodged, 64);
        assert_eq!(p.survived_single_digit_hp_count, 2);
        assert!(!p.game_ended_in_surrender);
    }

    #[test]
    fn global_filter_excludes_remakes_and_afk_early_surrenders() {
        let make_game = |queue_id: u32, duration: i64, surrender: bool, early: bool| Game {
            game_id: 1,
            queue_id,
            game_duration: duration,
            participants: vec![Participant {
                participant_id: 1,
                team_id: 100,
                champion_id: 1,
                stats: ParticipantStats {
                    game_ended_in_surrender: surrender,
                    game_ended_in_early_surrender: early,
                    ..Default::default()
                },
                ..Default::default()
            }],
            ..Default::default()
        };

        // Remake (<180s) -> excluded
        assert!(!is_valid_current_recent_game(&make_game(2400, 150, false, false)));
        // Early surrender flag -> excluded
        assert!(is_afk_or_early_surrender(&make_game(2400, 210, true, true)));
        assert!(!is_valid_current_recent_game(&make_game(2400, 210, true, true)));
        // AFK early surrender (<480s + surrender) -> excluded
        assert!(is_afk_or_early_surrender(&make_game(2400, 360, true, false)));
        assert!(!is_valid_current_recent_game(&make_game(2400, 360, true, false)));
        // Legitimate fast Hex ARAM stomp (5 min, NO surrender) -> kept
        assert!(!is_afk_or_early_surrender(&make_game(2400, 300, false, false)));
        assert!(is_valid_current_recent_game(&make_game(2400, 300, false, false)));
        // Normal surrender (>=480s) -> kept
        assert!(!is_afk_or_early_surrender(&make_game(2400, 600, true, false)));
        assert!(is_valid_current_recent_game(&make_game(2400, 600, true, false)));
    }
}
