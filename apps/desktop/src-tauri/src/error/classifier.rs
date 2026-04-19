//! Structured error classification with recovery flags.
//!
//! Single entry-point `classify()` inspects an IgentError and returns a
//! ClassifiedError with strategy bits the agent loop can branch on without
//! re-parsing error strings.

use super::IgentError;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailoverReason {
    RateLimit,
    ContextOverflow,
    AuthFailure,
    ServerError,
    ServerOverloaded,
    Timeout,
    ModelNotFound,
    Cancelled,
    IterationsExhausted,
    Unknown,
}

#[derive(Debug)]
#[allow(dead_code)]
pub struct ClassifiedError {
    pub reason: FailoverReason,
    pub retryable: bool,
    pub should_compress: bool,
    pub should_reauth: bool,
    pub delay: Option<Duration>,
}

/// Classify an IgentError into a structured recovery decision.
pub fn classify(error: &IgentError) -> ClassifiedError {
    match error {
        IgentError::RateLimit { .. } => ClassifiedError {
            reason: FailoverReason::RateLimit,
            retryable: true,
            should_compress: false,
            should_reauth: false,
            delay: None, // caller uses jittered_backoff
        },

        IgentError::ContextTooLong { .. } => ClassifiedError {
            reason: FailoverReason::ContextOverflow,
            retryable: true,
            should_compress: true,
            should_reauth: false,
            delay: None,
        },

        IgentError::AuthExpired { .. } => ClassifiedError {
            reason: FailoverReason::AuthFailure,
            retryable: false,
            should_compress: false,
            should_reauth: true,
            delay: None,
        },

        IgentError::ServerOverloaded { .. } => ClassifiedError {
            reason: FailoverReason::ServerOverloaded,
            retryable: true,
            should_compress: false,
            should_reauth: false,
            delay: Some(Duration::from_secs(5)),
        },

        IgentError::ModelNotFound { .. } => ClassifiedError {
            reason: FailoverReason::ModelNotFound,
            retryable: false,
            should_compress: false,
            should_reauth: false,
            delay: None,
        },

        IgentError::LlmApi { status, message } => classify_http(*status, message),

        IgentError::StreamStalled { .. } => ClassifiedError {
            reason: FailoverReason::Timeout,
            retryable: true,
            should_compress: false,
            should_reauth: false,
            delay: Some(Duration::from_secs(2)),
        },

        IgentError::StreamError(_) => ClassifiedError {
            reason: FailoverReason::ServerError,
            retryable: true,
            should_compress: false,
            should_reauth: false,
            delay: Some(Duration::from_secs(1)),
        },

        IgentError::Cancelled => ClassifiedError {
            reason: FailoverReason::Cancelled,
            retryable: false,
            should_compress: false,
            should_reauth: false,
            delay: None,
        },

        IgentError::MaxIterationsReached { .. } => ClassifiedError {
            reason: FailoverReason::IterationsExhausted,
            retryable: false,
            should_compress: false,
            should_reauth: false,
            delay: None,
        },

        // Default: unknown errors are retryable (most are transient network issues)
        _ => ClassifiedError {
            reason: FailoverReason::Unknown,
            retryable: true,
            should_compress: false,
            should_reauth: false,
            delay: Some(Duration::from_secs(2)),
        },
    }
}

fn classify_http(status: u16, message: &str) -> ClassifiedError {
    let msg_lower = message.to_lowercase();

    match status {
        429 => ClassifiedError {
            reason: FailoverReason::RateLimit,
            retryable: true,
            should_compress: false,
            should_reauth: false,
            delay: None,
        },
        413 => ClassifiedError {
            reason: FailoverReason::ContextOverflow,
            retryable: true,
            should_compress: true,
            should_reauth: false,
            delay: None,
        },
        401 | 403 => ClassifiedError {
            reason: FailoverReason::AuthFailure,
            retryable: false,
            should_compress: false,
            should_reauth: true,
            delay: None,
        },
        402 => {
            // Disambiguate billing vs transient rate limit (usage quota resets)
            let is_transient = msg_lower.contains("try again")
                || msg_lower.contains("resets")
                || msg_lower.contains("rate")
                || msg_lower.contains("usage limit");
            ClassifiedError {
                reason: if is_transient { FailoverReason::RateLimit } else { FailoverReason::AuthFailure },
                retryable: is_transient,
                should_compress: false,
                should_reauth: !is_transient,
                delay: None,
            }
        }
        404 if msg_lower.contains("model") => ClassifiedError {
            reason: FailoverReason::ModelNotFound,
            retryable: false,
            should_compress: false,
            should_reauth: false,
            delay: None,
        },
        500..=599 => {
            let overloaded = status == 503
                || msg_lower.contains("overloaded")
                || msg_lower.contains("capacity");
            ClassifiedError {
                reason: if overloaded { FailoverReason::ServerOverloaded } else { FailoverReason::ServerError },
                retryable: true,
                should_compress: false,
                should_reauth: false,
                delay: Some(Duration::from_secs(if overloaded { 5 } else { 2 })),
            }
        }
        _ => {
            // Heuristic: context overflow errors sometimes arrive as 400
            if msg_lower.contains("context")
                && (msg_lower.contains("length")
                    || msg_lower.contains("too long")
                    || msg_lower.contains("maximum")
                    || msg_lower.contains("exceed"))
            {
                return ClassifiedError {
                    reason: FailoverReason::ContextOverflow,
                    retryable: true,
                    should_compress: true,
                    should_reauth: false,
                    delay: None,
                };
            }
            // Unknown HTTP errors: default retryable
            ClassifiedError {
                reason: FailoverReason::Unknown,
                retryable: true,
                should_compress: false,
                should_reauth: false,
                delay: Some(Duration::from_secs(2)),
            }
        }
    }
}

/// Exponential backoff with bounded jitter to prevent thundering herd.
///
/// `attempt` is 1-based. Returns `min(base * 2^(attempt-1), max_delay)` plus
/// uniform jitter in `[0, 0.5 * delay)`.
pub fn jittered_backoff(attempt: u32, base_secs: f64, max_secs: f64) -> Duration {
    use rand::Rng;

    if base_secs <= 0.0 {
        return Duration::from_secs_f64(max_secs);
    }

    let exponent = attempt.saturating_sub(1);
    let delay = if exponent >= 63 {
        max_secs
    } else {
        (base_secs * 2.0_f64.powi(exponent as i32)).min(max_secs)
    };
    let jitter = rand::thread_rng().gen_range(0.0..delay * 0.5);
    Duration::from_secs_f64(delay + jitter)
}
