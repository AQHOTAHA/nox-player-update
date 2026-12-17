use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdaptiveRuleRecord {
    pub id: String,
    pub process_pattern: String,
    pub app_label: String,
    pub profile_id: String,
    pub max_music_volume: f64,
    pub ducking_floor: f64,
    pub enabled: bool,
}

pub fn init_database(path: &str) -> Result<()> {
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;

        CREATE TABLE IF NOT EXISTS tracks (
            id TEXT PRIMARY KEY,
            file_path TEXT NOT NULL UNIQUE,
            title TEXT NOT NULL,
            artist TEXT NOT NULL,
            album TEXT NOT NULL,
            duration_sec REAL NOT NULL,
            format TEXT NOT NULL,
            sample_rate INTEGER NOT NULL,
            replay_gain_db REAL DEFAULT 0.0,
            is_favorite INTEGER DEFAULT 0,
            last_played_at INTEGER,
            added_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS playlists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS playlist_tracks (
            playlist_id TEXT NOT NULL,
            track_id TEXT NOT NULL,
            position INTEGER NOT NULL,
            PRIMARY KEY (playlist_id, track_id)
        );

        CREATE TABLE IF NOT EXISTS adaptive_rules (
            id TEXT PRIMARY KEY,
            process_pattern TEXT NOT NULL,
            app_label TEXT NOT NULL,
            profile_id TEXT NOT NULL,
            max_music_volume REAL NOT NULL,
            ducking_floor REAL NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1
        );
        ",
    )?;
    Ok(())
}

pub fn list_adaptive_rules(path: &str) -> Result<Vec<AdaptiveRuleRecord>> {
    let conn = Connection::open(path)?;
    let mut stmt = conn.prepare(
        "SELECT id, process_pattern, app_label, profile_id, max_music_volume, ducking_floor, enabled
         FROM adaptive_rules
         ORDER BY rowid ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        let enabled_int: i64 = row.get(6)?;
        Ok(AdaptiveRuleRecord {
            id: row.get(0)?,
            process_pattern: row.get(1)?,
            app_label: row.get(2)?,
            profile_id: row.get(3)?,
            max_music_volume: row.get(4)?,
            ducking_floor: row.get(5)?,
            enabled: enabled_int != 0,
        })
    })?;

    let mut result = Vec::new();
    for item in rows {
        result.push(item?);
    }
    Ok(result)
}

pub fn upsert_adaptive_rule(path: &str, rule: &AdaptiveRuleRecord) -> Result<()> {
    let conn = Connection::open(path)?;
    conn.execute(
        "INSERT INTO adaptive_rules (id, process_pattern, app_label, profile_id, max_music_volume, ducking_floor, enabled)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
            process_pattern = excluded.process_pattern,
            app_label = excluded.app_label,
            profile_id = excluded.profile_id,
            max_music_volume = excluded.max_music_volume,
            ducking_floor = excluded.ducking_floor,
            enabled = excluded.enabled",
        params![
            rule.id,
            rule.process_pattern,
            rule.app_label,
            rule.profile_id,
            rule.max_music_volume,
            rule.ducking_floor,
            if rule.enabled { 1 } else { 0 },
        ],
    )?;
    Ok(())
}

pub fn delete_adaptive_rule(path: &str, rule_id: &str) -> Result<()> {
    let conn = Connection::open(path)?;
    conn.execute("DELETE FROM adaptive_rules WHERE id = ?1", params![rule_id])?;
    Ok(())
}
