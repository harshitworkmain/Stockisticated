use std::{path::Path, sync::Mutex};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Serialize, de::DeserializeOwned};

pub struct Store(Mutex<Connection>);

impl Store {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.pragma_update(None, "journal_mode", "wal")?;
        db.execute(
            "create table if not exists settings (key text primary key, value text not null)",
            [],
        )?;
        Ok(Self(Mutex::new(db)))
    }

    pub fn get<T: DeserializeOwned>(&self, key: &str) -> Option<T> {
        let text: String = self
            .0
            .lock()
            .unwrap()
            .query_row("select value from settings where key = ?", [key], |r| {
                r.get(0)
            })
            .optional()
            .ok()??;
        serde_json::from_str(&text).ok()
    }

    pub fn set<T: Serialize>(&self, key: &str, value: &T) -> Result<(), String> {
        let text = serde_json::to_string(value).map_err(|e| e.to_string())?;
        self.0
            .lock()
            .unwrap()
            .execute(
                "insert into settings values (?, ?)
                 on conflict (key) do update set value = excluded.value",
                params![key, text],
            )
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}
