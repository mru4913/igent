//! Read/write `~/.igent/settings.json` with atomic writes.
//! Also exposes a schema that the frontend uses to dynamically render the Settings UI.
//! Includes memory/data reset functionality.

use super::common::user_err;
use crate::bootstrap::paths::{
    igent_db_path, igent_dir, igent_memories_dir, igent_sessions_dir, igent_settings_path,
};
use crate::state::AppState;
use crate::types::ipc::IgentConfig;
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub fn settings_read() -> Result<Value, String> {
    let path = igent_settings_path()?;
    if !path.exists() {
        return Ok(serde_json::json!({}));
    }
    let text = fs::read_to_string(&path)
        .map_err(|e| user_err("read settings file", e))?;
    serde_json::from_str(&text)
        .map_err(|e| user_err("parse settings", e))
}

#[tauri::command]
pub fn settings_write(settings: Value) -> Result<(), String> {
    let dir = igent_dir()?;
    fs::create_dir_all(&dir)
        .map_err(|e| user_err("create settings dir", e))?;
    let path = igent_settings_path()?;
    let tmp = path.with_extension("json.tmp");
    let pretty = serde_json::to_string_pretty(&settings)
        .map_err(|e| user_err("serialize settings", e))?;
    {
        let mut f = fs::File::create(&tmp)
            .map_err(|e| user_err("write settings", e))?;
        f.write_all(pretty.as_bytes())
            .map_err(|e| user_err("write settings", e))?;
        f.sync_all()
            .map_err(|e| user_err("flush settings", e))?;
    }
    fs::rename(&tmp, &path)
        .map_err(|e| user_err("save settings", e))
}

#[tauri::command]
pub fn settings_path_string() -> Result<String, String> {
    igent_settings_path().map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn settings_apply(
    state: State<'_, Arc<AppState>>,
    settings: Value,
) -> Result<(), String> {
    let config: IgentConfig = serde_json::from_value(settings)
        .map_err(|e| user_err("parse settings", e))?;
    state
        .update_config(config)
        .map_err(|e| user_err("apply settings", e))?;
    tracing::info!("Settings hot-applied to AppState");
    Ok(())
}

/// Returns a JSON schema describing all settings that the frontend should render.
/// The frontend uses this to dynamically build the Settings UI without hard-coding fields.
#[tauri::command]
pub fn settings_schema() -> Value {
    serde_json::json!({
        "groups": [
            { "id": "general",   "title": "通用",    "description": "通用偏好与外观", "order": 0 },
            { "id": "llm",       "title": "模型",    "description": "模型与 API 配置", "order": 1 },
            { "id": "agent",     "title": "智能体",  "description": "智能体行为参数",  "order": 2 },
            { "id": "mcp",       "title": "MCP 插件", "description": "MCP 服务器与外部工具集成", "order": 3 }
        ],
        "items": [
            {
                "key": "appearance.theme",
                "type": "enum",
                "title": "主题",
                "description": "界面主题",
                "default": "system",
                "group": "general",
                "order": 1,
                "enum": ["light", "dark", "system"],
                "enumLabels": ["浅色", "深色", "跟随系统"]
            },
            {
                "key": "general.workingDirectory",
                "type": "directory",
                "title": "默认工作目录",
                "description": "Shell 命令和文件操作的默认根目录，对话中可临时切换",
                "default": "",
                "group": "general",
                "order": 2,
                "placeholder": "~/Documents/Projects"
            },
            {
                "key": "llm.model",
                "type": "string",
                "title": "模型名称",
                "description": "使用的 AI 模型名称（任意 OpenAI 兼容模型）",
                "default": "gpt-4o",
                "group": "llm",
                "order": 1,
                "placeholder": "gpt-4o, claude-sonnet-4-..., deepseek-chat"
            },
            {
                "key": "llm.apiKey",
                "type": "string",
                "title": "API 密钥",
                "description": "OpenAI 兼容 API 密钥",
                "default": "",
                "group": "llm",
                "order": 2,
                "secret": true,
                "placeholder": "sk-..."
            },
            {
                "key": "llm.baseUrl",
                "type": "string",
                "title": "API 地址",
                "description": "自定义 API 端点，留空使用 OpenAI 默认地址",
                "default": "",
                "group": "llm",
                "order": 3,
                "placeholder": "https://api.openai.com/v1"
            },
            {
                "key": "llm.temperature",
                "type": "number",
                "title": "随机性",
                "description": "控制回复的随机性（0 = 确定性，2 = 高随机）",
                "default": 0.7,
                "group": "llm",
                "order": 4,
                "min": 0,
                "max": 2,
                "step": 0.1
            },
            {
                "key": "llm.maxTokens",
                "type": "number",
                "title": "最大 Token 数",
                "description": "单次回复最大 token 数",
                "default": 4096,
                "group": "llm",
                "order": 5,
                "min": 1,
                "max": 128000
            },
            {
                "key": "agent.maxIterations",
                "type": "number",
                "title": "最大迭代次数",
                "description": "思考→行动→观察 循环的最大迭代次数",
                "default": 30,
                "group": "agent",
                "order": 1,
                "min": 1,
                "max": 100
            },
            {
                "key": "agent.contextWindowMessages",
                "type": "number",
                "title": "上下文窗口",
                "description": "加载到上下文的最近消息数量",
                "default": 50,
                "group": "agent",
                "order": 2,
                "min": 5,
                "max": 500
            },
            {
                "key": "agent.streamStallTimeoutSecs",
                "type": "number",
                "title": "流式超时",
                "description": "流式输出无数据超时时间（秒）",
                "default": 90,
                "group": "agent",
                "order": 3,
                "min": 10,
                "max": 600
            }
        ]
    })
}

// ─── Reset Memory ────────────────────────────────────────────────────────────

/// Phase 1: Preview what will be deleted. Returns a summary for the user to review.
#[tauri::command]
pub fn settings_reset_preview() -> Result<Value, String> {
    let igent = igent_dir().map_err(|e| user_err("resolve igent dir", e))?;

    let mut files: Vec<String> = Vec::new();
    let mut total_bytes: u64 = 0;

    let collect = |dir: &std::path::Path, files: &mut Vec<String>, total: &mut u64| {
        if !dir.exists() {
            return;
        }
        if dir.is_file() {
            if let Ok(meta) = fs::metadata(dir) {
                *total += meta.len();
            }
            files.push(dir.display().to_string());
            return;
        }
        for entry in walkdir::WalkDir::new(dir).into_iter().flatten() {
            if entry.file_type().is_file() {
                if let Ok(meta) = entry.metadata() {
                    *total += meta.len();
                }
                files.push(entry.path().display().to_string());
            }
        }
    };

    // Database files
    let db = igent_db_path().unwrap_or_default();
    for suffix in &["", "-wal", "-shm"] {
        let p = std::path::PathBuf::from(format!("{}{suffix}", db.display()));
        collect(&p, &mut files, &mut total_bytes);
    }

    // Sessions directory
    let sessions = igent_sessions_dir().unwrap_or_default();
    collect(&sessions, &mut files, &mut total_bytes);

    // Memories directory (new layout)
    let memories = igent_memories_dir().unwrap_or_default();
    collect(&memories, &mut files, &mut total_bytes);

    // Legacy directories that may exist
    for subdir in &["memory", "context"] {
        let legacy = igent.join(subdir);
        collect(&legacy, &mut files, &mut total_bytes);
    }

    let size_mb = (total_bytes as f64) / (1024.0 * 1024.0);

    Ok(serde_json::json!({
        "fileCount": files.len(),
        "totalSizeMb": format!("{size_mb:.2}"),
        "files": files,
    }))
}

/// Phase 2: Execute the reset after the user has confirmed twice.
#[tauri::command]
pub fn settings_reset_execute() -> Result<Value, String> {
    let igent = igent_dir().map_err(|e| user_err("resolve igent dir", e))?;

    let mut deleted = 0u32;
    let mut errors: Vec<String> = Vec::new();

    // Delete database files
    let db = igent_db_path().unwrap_or_default();
    for suffix in &["", "-wal", "-shm"] {
        let p = std::path::PathBuf::from(format!("{}{suffix}", db.display()));
        if p.exists() {
            match fs::remove_file(&p) {
                Ok(_) => deleted += 1,
                Err(e) => errors.push(format!("{}: {e}", p.display())),
            }
        }
    }

    // Remove entire sessions directory
    let sessions = igent_sessions_dir().unwrap_or_default();
    if sessions.exists() {
        match fs::remove_dir_all(&sessions) {
            Ok(_) => {
                tracing::info!("Removed sessions directory");
                deleted += 1;
            }
            Err(e) => errors.push(format!("sessions/: {e}")),
        }
    }

    // Remove entire memories directory
    let memories = igent_memories_dir().unwrap_or_default();
    if memories.exists() {
        match fs::remove_dir_all(&memories) {
            Ok(_) => {
                tracing::info!("Removed memories directory");
                deleted += 1;
            }
            Err(e) => errors.push(format!("memories/: {e}")),
        }
    }

    // Remove legacy directories
    for subdir in &["memory", "context"] {
        let legacy = igent.join(subdir);
        if legacy.exists() {
            match fs::remove_dir_all(&legacy) {
                Ok(_) => {
                    tracing::info!("Removed legacy directory: {subdir}");
                    deleted += 1;
                }
                Err(e) => errors.push(format!("{subdir}/: {e}")),
            }
        }
    }

    // Re-run bootstrap to recreate directories and default memory files
    if let Err(e) = crate::bootstrap::run() {
        errors.push(format!("bootstrap: {e}"));
    }

    tracing::info!(deleted, error_count = errors.len(), "Memory reset complete");

    Ok(serde_json::json!({
        "deleted": deleted,
        "errors": errors,
    }))
}
