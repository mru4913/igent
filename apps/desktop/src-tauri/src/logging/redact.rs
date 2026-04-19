//! Redact sensitive values (API keys, tokens) from log output.
//!
//! Approach: a tracing Layer that intercepts events and replaces sensitive
//! field values before they reach downstream formatters (file/stderr).
//! For v0.1, we use a simpler approach: utility functions that callers use
//! to sanitize values before passing them to tracing macros.

/// Redacts a string value — keeps the first 4 and last 4 chars visible.
/// Returns "[REDACTED]" for short values.
/// Uses char boundaries (not byte offsets) to be safe with UTF-8 input.
pub fn redact_value(value: &str) -> String {
    let chars: Vec<char> = value.chars().collect();
    if chars.len() <= 12 {
        return "[REDACTED]".into();
    }
    let prefix: String = chars[..4].iter().collect();
    let suffix: String = chars[chars.len() - 4..].iter().collect();
    format!("{prefix}...{suffix}")
}

/// Redact an optional API key for safe logging.
pub fn redact_api_key(key: &Option<String>) -> String {
    match key {
        Some(k) if !k.is_empty() => redact_value(k),
        _ => "[not set]".into(),
    }
}
