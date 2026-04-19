//! Shared utilities for tool implementations.

use crate::error::{IgentError, Result};
use std::io::Write as _;
use std::path::Path;

// ─── UTF-8 safe string truncation ────────────────────────────────────────────

/// Find the largest byte index <= `max_bytes` that is a valid char boundary.
pub fn char_boundary(s: &str, max_bytes: usize) -> usize {
    if max_bytes >= s.len() {
        return s.len();
    }
    let mut i = max_bytes;
    while i > 0 && !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}

/// Find the smallest byte index from the end such that `s[index..]` is <= `max_bytes`.
pub fn char_boundary_back(s: &str, max_bytes: usize) -> usize {
    if max_bytes >= s.len() {
        return 0;
    }
    let mut i = s.len() - max_bytes;
    while i < s.len() && !s.is_char_boundary(i) {
        i += 1;
    }
    i
}

// ─── Atomic file write ──────────────────────────────────────────────────────

/// Write `content` to `path` atomically via temp file → fsync → rename.
/// Creates parent directories if needed. Cleans up temp file on failure.
pub fn atomic_write(path: &Path, content: &str) -> Result<()> {
    let parent = path.parent().unwrap_or(Path::new("."));
    if !parent.exists() {
        std::fs::create_dir_all(parent).map_err(|e| IgentError::Io(e))?;
    }

    let tmp_path = parent.join(format!(".igent_tmp_{}", uuid::Uuid::new_v4().simple()));

    let write_result = (|| -> std::result::Result<(), std::io::Error> {
        let mut file = std::fs::File::create(&tmp_path)?;
        file.write_all(content.as_bytes())?;
        file.sync_all()?;
        std::fs::rename(&tmp_path, path)?;
        Ok(())
    })();

    if let Err(e) = write_result {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(IgentError::Io(e));
    }
    Ok(())
}
