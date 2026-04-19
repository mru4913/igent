//! Logging system: daily rolling file + stderr, with secrets redaction.
//!
//! Log files go to ~/.igent/logs/igent.YYYY-MM-DD.log
//! Retention: 7 days (older files are pruned on startup).

pub mod redact;

use crate::bootstrap::paths::igent_logs_dir;
use std::fs;
use tracing_appender::rolling::{RollingFileAppender, Rotation};
use tracing_subscriber::{
    fmt, layer::SubscriberExt, util::SubscriberInitExt, EnvFilter,
};

/// Initialize the global tracing subscriber.
/// Call once at application startup (before bootstrap).
pub fn init() -> anyhow::Result<()> {
    let logs_dir = igent_logs_dir().map_err(|e| anyhow::anyhow!(e))?;
    fs::create_dir_all(&logs_dir)?;

    prune_old_logs(&logs_dir, 7);

    let file_appender = RollingFileAppender::new(Rotation::DAILY, &logs_dir, "igent.log");

    let env_filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("igent=debug,warn"));

    tracing_subscriber::registry()
        .with(env_filter)
        .with(
            fmt::layer()
                .with_writer(file_appender)
                .with_ansi(false)
                .json(),
        )
        .with(
            fmt::layer()
                .with_writer(std::io::stderr)
                .with_ansi(true)
                .pretty(),
        )
        .init();

    tracing::info!("Igent logging initialized, log dir: {}", logs_dir.display());
    Ok(())
}

/// Remove log files older than `keep_days` days.
fn prune_old_logs(logs_dir: &std::path::Path, keep_days: i64) {
    let cutoff = chrono::Utc::now() - chrono::Duration::days(keep_days);
    let Ok(entries) = fs::read_dir(logs_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("log") {
            continue;
        }
        if let Ok(meta) = fs::metadata(&path) {
            if let Ok(modified) = meta.modified() {
                let modified: chrono::DateTime<chrono::Utc> = modified.into();
                if modified < cutoff {
                    let _ = fs::remove_file(&path);
                }
            }
        }
    }
}
