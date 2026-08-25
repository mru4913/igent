//! Avatar / VRM commands: model library, mod loader, pet window, debug events.
//!
//! All user-writable paths live under `~/.igent/avatars/**`. The mod loader
//! copies files from a *directory* supplied by the user (v0.2) and runs every
//! relative path through [`sanitize_relative`] + an extension whitelist to
//! prevent directory traversal and unexpected binaries from landing on disk.
//! A true zip-based installer is tracked for v0.3.

use std::fs;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::bootstrap::paths::{
    igent_avatar_mods_dir, igent_avatar_thumbs_dir, igent_avatars_dir,
};
#[cfg(debug_assertions)]
use crate::types::ipc::AgentEventPayload;

// ─── Types (mirrors frontend types/avatar.ts) ────────────────────────────

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AvatarModel {
    pub id: String,
    pub name: String,
    /// Tauri-served URL (absolute path under the HOME fs scope).
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumbnail: Option<String>,
    pub source: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DanceMeta {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    pub vrma_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoicepackMeta {
    pub id: String,
    pub name: String,
    /// zone id → list of audio file paths (absolute, under mods/<id>/)
    pub zones: std::collections::HashMap<String, Vec<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModEntry {
    pub id: String,
    pub kind: &'static str,
    pub name: String,
    pub enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dance: Option<DanceMeta>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub voicepack: Option<VoicepackMeta>,
}

// Manifest inside a mod directory (kind tag distinguishes payload shape).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ModManifest {
    Dance {
        id: String,
        name: String,
        #[serde(default)]
        author: Option<String>,
        /// Relative path inside the zip
        vrma: String,
        #[serde(default)]
        audio: Option<String>,
        #[serde(default)]
        duration: Option<f64>,
    },
    Voicepack {
        id: String,
        name: String,
        /// zone → list of relative audio paths inside the zip
        zones: std::collections::HashMap<String, Vec<String>>,
    },
}

// ─── Helpers ─────────────────────────────────────────────────────────────

fn path_to_tauri_url(p: &Path) -> String {
    // Tauri serves files via the asset:// protocol; fall back to file:// URL
    // when the built-in asset protocol is not configured (safe since HOME is
    // already in the fs allowlist).
    format!("file://{}", p.to_string_lossy())
}

fn sanitize_relative(rel: &Path) -> Result<PathBuf, String> {
    let mut out = PathBuf::new();
    for comp in rel.components() {
        match comp {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            _ => return Err(format!("unsafe path component in {:?}", rel)),
        }
    }
    Ok(out)
}

fn id_from_filename(path: &Path) -> String {
    path.file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("unknown")
        .to_string()
}

// ─── Model library ───────────────────────────────────────────────────────

#[tauri::command]
pub fn avatar_list_models() -> Result<Vec<AvatarModel>, String> {
    let dir = igent_avatars_dir().map_err(|e| e)?;
    let thumbs = igent_avatar_thumbs_dir().unwrap_or_default();
    let mut out = Vec::new();
    if !dir.exists() {
        return Ok(out);
    }
    for entry in fs::read_dir(&dir).map_err(|e| format!("read_dir: {e}"))? {
        let entry = entry.map_err(|e| format!("entry: {e}"))?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if path.extension().and_then(|s| s.to_str()) != Some("vrm") {
            continue;
        }
        let id = id_from_filename(&path);
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&id)
            .to_string();
        let thumb_candidate = thumbs.join(format!("{id}.png"));
        let thumbnail = if thumb_candidate.exists() {
            Some(path_to_tauri_url(&thumb_candidate))
        } else {
            None
        };
        out.push(AvatarModel {
            id,
            name,
            url: path_to_tauri_url(&path),
            thumbnail,
            source: "user",
        });
    }
    Ok(out)
}

#[tauri::command]
pub fn avatar_set_active(id: String) -> Result<(), String> {
    // No-op in backend for now — frontend persists via settings. Kept so the
    // frontend has a stable invoke target and we can later write to settings.
    tracing::debug!(active_model = %id, "avatar_set_active");
    Ok(())
}

#[tauri::command]
pub fn avatar_import_models(paths: Vec<String>) -> Result<Vec<AvatarModel>, String> {
    let target = igent_avatars_dir()?;
    fs::create_dir_all(&target).map_err(|e| format!("mkdir: {e}"))?;
    for p in paths {
        let src = PathBuf::from(&p);
        if !src.exists() {
            continue;
        }
        let file_name = src
            .file_name()
            .ok_or_else(|| "source path missing file name".to_string())?;
        let dst = target.join(file_name);
        if dst.exists() {
            continue;
        }
        fs::copy(&src, &dst).map_err(|e| format!("copy: {e}"))?;
    }
    avatar_list_models()
}

#[tauri::command]
pub fn avatar_delete_model(id: String) -> Result<(), String> {
    let target = igent_avatars_dir()?;
    for entry in fs::read_dir(&target).map_err(|e| format!("read_dir: {e}"))? {
        let entry = entry.map_err(|e| format!("entry: {e}"))?;
        let path = entry.path();
        if path.file_stem().and_then(|s| s.to_str()) == Some(&id) {
            let _ = fs::remove_file(&path);
        }
    }
    Ok(())
}

// ─── Mods ────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn avatar_list_mods() -> Result<Vec<ModEntry>, String> {
    let dir = igent_avatar_mods_dir()?;
    let mut out = Vec::new();
    if !dir.exists() {
        return Ok(out);
    }
    for entry in fs::read_dir(&dir).map_err(|e| format!("read_dir: {e}"))? {
        let entry = entry.map_err(|e| format!("entry: {e}"))?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let manifest_path = path.join("manifest.json");
        if !manifest_path.exists() {
            continue;
        }
        let raw = match fs::read_to_string(&manifest_path) {
            Ok(v) => v,
            Err(_) => continue,
        };
        let manifest: ModManifest = match serde_json::from_str(&raw) {
            Ok(m) => m,
            Err(e) => {
                tracing::warn!(?path, err = %e, "bad manifest, skipping");
                continue;
            }
        };
        let enabled = !path.join(".disabled").exists();
        match manifest {
            ModManifest::Dance {
                id,
                name,
                author,
                vrma,
                audio,
                duration,
            } => {
                let vrma_abs = path.join(&vrma);
                if !vrma_abs.exists() {
                    continue;
                }
                out.push(ModEntry {
                    id: id.clone(),
                    kind: "dance",
                    name: name.clone(),
                    enabled,
                    dance: Some(DanceMeta {
                        id,
                        name,
                        author,
                        vrma_url: path_to_tauri_url(&vrma_abs),
                        audio_url: audio.map(|a| path_to_tauri_url(&path.join(&a))),
                        duration,
                    }),
                    voicepack: None,
                });
            }
            ModManifest::Voicepack {
                id,
                name,
                zones,
            } => {
                let mut resolved = std::collections::HashMap::new();
                for (k, vs) in zones {
                    let urls = vs
                        .into_iter()
                        .map(|v| path_to_tauri_url(&path.join(v)))
                        .collect();
                    resolved.insert(k, urls);
                }
                out.push(ModEntry {
                    id: id.clone(),
                    kind: "voicepack",
                    name: name.clone(),
                    enabled,
                    dance: None,
                    voicepack: Some(VoicepackMeta {
                        id,
                        name,
                        zones: resolved,
                    }),
                });
            }
        }
    }
    Ok(out)
}

// v0.2: the mod installer accepts a *directory* containing manifest.json plus
// payload files. The frontend picks a directory via the dialog plugin (or we
// accept a manifest.json path whose parent is treated as the root). Zip
// support is tracked for v0.3 — it requires bundling a zip crate which would
// swell the binary and complicate offline builds.
//
// Security: every copied path is validated through `sanitize_relative` so it
// cannot escape `mods/<id>/` via `..` components or absolute paths.
#[tauri::command]
pub fn avatar_install_mod(source_path: String) -> Result<String, String> {
    let src = PathBuf::from(&source_path);
    let (root, manifest_path) = if src.is_dir() {
        (src.clone(), src.join("manifest.json"))
    } else if src.file_name().and_then(|n| n.to_str()) == Some("manifest.json") {
        let parent = src
            .parent()
            .ok_or_else(|| "manifest has no parent directory".to_string())?
            .to_path_buf();
        (parent, src.clone())
    } else {
        return Err(
            "source must be a mod directory or a manifest.json file".into(),
        );
    };
    if !manifest_path.exists() {
        return Err(format!("manifest.json not found at {:?}", manifest_path));
    }
    let manifest_str =
        fs::read_to_string(&manifest_path).map_err(|e| format!("read manifest: {e}"))?;
    let manifest: ModManifest = serde_json::from_str(&manifest_str)
        .map_err(|e| format!("manifest parse error: {e}"))?;
    let mod_id = match &manifest {
        ModManifest::Dance { id, .. } | ModManifest::Voicepack { id, .. } => id.clone(),
    };
    if mod_id.is_empty() || mod_id.contains('/') || mod_id.contains('\\') {
        return Err("manifest id invalid".into());
    }

    let mods_dir = igent_avatar_mods_dir()?;
    fs::create_dir_all(&mods_dir).map_err(|e| format!("mkdir mods: {e}"))?;
    let target_dir = mods_dir.join(&mod_id);
    if target_dir.exists() {
        fs::remove_dir_all(&target_dir).map_err(|e| format!("clean existing: {e}"))?;
    }
    fs::create_dir_all(&target_dir).map_err(|e| format!("mkdir target: {e}"))?;

    const ALLOWED: [&str; 8] = [
        "json", "vrma", "vrm", "mp3", "ogg", "wav", "flac", "png",
    ];
    copy_mod_tree(&root, &root, &target_dir, &ALLOWED)?;

    Ok(mod_id)
}

fn copy_mod_tree(
    root: &Path,
    cur: &Path,
    dst_root: &Path,
    allowed: &[&str],
) -> Result<(), String> {
    for entry in fs::read_dir(cur).map_err(|e| format!("read_dir {cur:?}: {e}"))? {
        let entry = entry.map_err(|e| format!("entry: {e}"))?;
        let path = entry.path();
        let rel = path
            .strip_prefix(root)
            .map_err(|_| "failed to strip prefix".to_string())?;
        let safe = sanitize_relative(rel)?;
        if path.is_dir() {
            let out_dir = dst_root.join(&safe);
            fs::create_dir_all(&out_dir).map_err(|e| format!("mkdir: {e}"))?;
            copy_mod_tree(root, &path, dst_root, allowed)?;
            continue;
        }
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !allowed.contains(&ext.as_str()) {
            continue;
        }
        let out_path = dst_root.join(&safe);
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("mkdir: {e}"))?;
        }
        fs::copy(&path, &out_path).map_err(|e| format!("copy: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn avatar_enable_mod(id: String, enabled: bool) -> Result<(), String> {
    let p = igent_avatar_mods_dir()?.join(&id);
    if !p.exists() {
        return Err(format!("mod {id} not found"));
    }
    let marker = p.join(".disabled");
    if enabled {
        let _ = fs::remove_file(&marker);
    } else {
        let _ = fs::write(&marker, b"");
    }
    Ok(())
}

#[tauri::command]
pub fn avatar_delete_mod(id: String) -> Result<(), String> {
    let p = igent_avatar_mods_dir()?.join(&id);
    if p.exists() {
        fs::remove_dir_all(&p).map_err(|e| format!("rm: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn avatar_list_dances() -> Result<Vec<DanceMeta>, String> {
    let all = avatar_list_mods()?;
    Ok(all
        .into_iter()
        .filter_map(|m| if m.kind == "dance" { m.dance } else { None })
        .collect())
}

// ─── Pet window ──────────────────────────────────────────────────────────

#[tauri::command]
pub fn avatar_pet_window_show(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("avatar-pet") {
        win.show().map_err(|e| format!("show: {e}"))?;
        win.set_focus().ok();
        return Ok(());
    }
    let builder = WebviewWindowBuilder::new(
        &app,
        "avatar-pet",
        WebviewUrl::App("index.html?window=avatar-pet".into()),
    )
    .title("Igent Pet")
    .inner_size(320.0, 480.0)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .resizable(true)
    .skip_taskbar(true);

    builder.build().map_err(|e| format!("build pet window: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn avatar_pet_window_hide(app: AppHandle) -> Result<(), String> {
    // 仅隐藏而不销毁：下次 show 时直接复用现有 webview，保留 VRM/WebGL 上下文
    // 与事件订阅。main.rs 的全局 CloseRequested 拦截同样会把用户点 X 的关闭
    // 行为转成 hide，因此不需要在这里额外处理 close 事件。
    if let Some(win) = app.get_webview_window("avatar-pet") {
        win.hide().map_err(|e| format!("hide: {e}"))?;
    }
    Ok(())
}

// ─── Debug ───────────────────────────────────────────────────────────────

/// Debug helper: push an Emotion event to all windows so the avatar can be
/// exercised without a live Agent run. Intended for manual smoke testing;
/// only compiled in debug builds so release binaries cannot spoof agent state.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn avatar_emit_emotion(
    app: AppHandle,
    name: String,
    intensity: f64,
) -> Result<(), String> {
    let payload = AgentEventPayload::Emotion { name, intensity };
    app.emit("agent-event", &payload)
        .map_err(|e| format!("emit: {e}"))?;
    Ok(())
}

#[cfg(not(debug_assertions))]
#[tauri::command]
pub fn avatar_emit_emotion(
    _app: AppHandle,
    _name: String,
    _intensity: f64,
) -> Result<(), String> {
    Err("avatar_emit_emotion is only available in debug builds".into())
}
