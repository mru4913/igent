//! Token usage metering.
//!
//! Records prompt + completion tokens per model per day into usage_daily table.

use crate::error::{IgentError, Result};
use rusqlite::Connection;

/// Record token usage for a completed LLM call.
pub fn record_usage(
    conn: &Connection,
    model: &str,
    prompt_tokens: i64,
    completion_tokens: i64,
) -> Result<()> {
    let date = chrono::Utc::now().format("%Y-%m-%d").to_string();

    conn.execute(
        r#"
        INSERT INTO usage_daily (date, model, prompt_tokens, completion_tokens)
        VALUES (?1, ?2, ?3, ?4)
        ON CONFLICT(date, model) DO UPDATE SET
            prompt_tokens = prompt_tokens + excluded.prompt_tokens,
            completion_tokens = completion_tokens + excluded.completion_tokens
        "#,
        rusqlite::params![date, model, prompt_tokens, completion_tokens],
    )
    .map_err(IgentError::Database)?;

    tracing::debug!(
        model,
        prompt_tokens,
        completion_tokens,
        "Token usage recorded"
    );

    Ok(())
}

/// Get total usage for today.
#[allow(dead_code)]
pub fn get_today_usage(conn: &Connection) -> Result<Vec<DailyUsage>> {
    let date = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let mut stmt = conn
        .prepare(
            "SELECT model, prompt_tokens, completion_tokens FROM usage_daily WHERE date = ?1",
        )
        .map_err(IgentError::Database)?;

    let rows = stmt
        .query_map([&date], |row| {
            Ok(DailyUsage {
                model: row.get(0)?,
                prompt_tokens: row.get(1)?,
                completion_tokens: row.get(2)?,
            })
        })
        .map_err(IgentError::Database)?;

    rows.collect::<std::result::Result<Vec<_>, _>>()
        .map_err(IgentError::Database)
}

#[derive(Debug, serde::Serialize)]
#[allow(dead_code)]
pub struct DailyUsage {
    pub model: String,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
}
