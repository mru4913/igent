//! Unified error types for Igent.
//!
//! Layered error handling:
//! - RateLimit (429) → retry with jittered backoff
//! - ContextTooLong (413) → compress then truncate
//! - AuthExpired (401) → prompt user to re-enter API key
//! - HallucinatedTool → inject error message, let model self-correct
//! - ServerOverloaded (503) → backoff + retry
//! - ModelNotFound (404) → surface to user

pub mod classifier;

use thiserror::Error;

#[derive(Debug, Error)]
#[allow(dead_code)]
pub enum IgentError {
    // LLM API errors (layered recovery chain)
    #[error("Rate limit exceeded (429): {message}")]
    RateLimit { message: String },

    #[error("Context too long (413): {message}")]
    ContextTooLong { message: String },

    #[error("Auth expired (401): {message}")]
    AuthExpired { message: String },

    #[error("LLM API error {status}: {message}")]
    LlmApi { status: u16, message: String },

    #[error("Server overloaded (503): {message}")]
    ServerOverloaded { message: String },

    #[error("Model not found: {model}")]
    ModelNotFound { model: String },

    #[error("LLM stream stalled: no data for {seconds}s")]
    StreamStalled { seconds: u64 },

    #[error("LLM stream error: {0}")]
    StreamError(String),

    // Agent loop errors
    #[error("Max iterations ({max}) reached without final response")]
    MaxIterationsReached { max: u32 },

    #[error("Agent cancelled by user")]
    Cancelled,

    #[error("Unknown tool called by model: {name}")]
    HallucinatedTool { name: String },

    #[error("Tool execution failed [{name}]: {message}")]
    ToolExecution { name: String, message: String },

    #[error("Tool requires approval: {name}")]
    ApprovalRequired { name: String },

    #[error("Tool approval denied: {name}")]
    ApprovalDenied { name: String },

    #[error("Tool execution timed out [{name}]: {seconds}s")]
    ToolTimeout { name: String, seconds: u64 },

    // Storage errors
    #[error("Database error: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),

    // Bootstrap errors
    #[error("Bootstrap failed: {0}")]
    Bootstrap(String),

    // Settings errors
    #[error("Settings error: {0}")]
    Settings(String),

    // Generic
    #[error("{0}")]
    Other(String),
}

impl IgentError {
    /// User-facing message for frontend Toast — no technical details.
    pub fn to_user_message(&self) -> String {
        match self {
            IgentError::RateLimit { .. } => "请求过于频繁，请稍后重试".into(),
            IgentError::ContextTooLong { .. } => "对话过长，已自动裁剪历史消息".into(),
            IgentError::AuthExpired { .. } => "API Key 已失效，请在设置中重新填写".into(),
            IgentError::LlmApi { status, .. } => {
                format!("AI 服务暂时不可用 (HTTP {status})，请稍后重试")
            }
            IgentError::ServerOverloaded { .. } => "AI 服务繁忙，正在重试".into(),
            IgentError::ModelNotFound { model } => {
                format!("模型「{model}」不存在，请检查设置")
            }
            IgentError::StreamStalled { .. } => "AI 响应超时，请重试".into(),
            IgentError::StreamError(_) => "AI 响应中断，请重试".into(),
            IgentError::MaxIterationsReached { max } => {
                format!("Agent 已执行 {max} 轮，自动停止")
            }
            IgentError::Cancelled => "已取消".into(),
            IgentError::HallucinatedTool { .. } => "AI 尝试使用未知工具，已跳过".into(),
            IgentError::ToolExecution { name, .. } => {
                format!("工具「{name}」执行失败，请重试")
            }
            IgentError::ApprovalRequired { name } => {
                format!("工具「{name}」需要你的确认")
            }
            IgentError::ApprovalDenied { name } => {
                format!("已拒绝工具「{name}」的执行")
            }
            IgentError::ToolTimeout { name, .. } => {
                format!("工具「{name}」执行超时")
            }
            IgentError::Database(_) => "数据存储异常，请重启应用".into(),
            IgentError::Io(_) => "文件读写失败，请检查磁盘空间".into(),
            IgentError::Json(_) => "数据格式异常，请重试".into(),
            IgentError::Bootstrap(_) => "应用初始化失败，请重启".into(),
            IgentError::Settings(_) => "设置读取失败，请检查配置文件".into(),
            IgentError::Other(_) => "发生未知错误，请重试".into(),
        }
    }
}

/// Convenience alias used throughout the codebase.
pub type Result<T> = std::result::Result<T, IgentError>;
