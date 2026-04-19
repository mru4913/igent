//! Background process registry: spawn, track, and manage long-running processes.
//!
//! Processes are spawned from `shell(background=true)` and tracked with a rolling
//! output buffer. The `process` tool provides lifecycle operations.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};

const MAX_OUTPUT_CHARS: usize = 200_000;
const MAX_PROCESSES: usize = 64;
const FINISHED_TTL_SECS: u64 = 1800;

pub struct ProcessSession {
    pub id: String,
    pub command: String,
    pub pid: Option<u32>,
    pub started_at: chrono::DateTime<chrono::Utc>,
    pub exited: Arc<Mutex<bool>>,
    pub exit_code: Arc<Mutex<Option<i32>>>,
    /// How the process terminated: "exited" | "killed" | "signal"
    pub termination_reason: Arc<Mutex<Option<String>>>,
    pub output_buffer: Arc<Mutex<String>>,
    finished_at: Arc<Mutex<Option<std::time::Instant>>>,
    child: Arc<Mutex<Option<Child>>>,
    stdin_tx: Arc<Mutex<Option<tokio::process::ChildStdin>>>,
}

impl ProcessSession {
    fn summary(&self) -> serde_json::Value {
        let exited = *self.exited.lock().unwrap_or_else(|e| e.into_inner());
        let exit_code = *self.exit_code.lock().unwrap_or_else(|e| e.into_inner());
        let termination_reason = self
            .termination_reason
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        let buf_len = self.output_buffer.lock()
            .map(|b| b.len())
            .unwrap_or(0);
        serde_json::json!({
            "session_id": self.id,
            "command": self.command,
            "pid": self.pid,
            "started_at": self.started_at.to_rfc3339(),
            "exited": exited,
            "exit_code": exit_code,
            "termination_reason": termination_reason,
            "output_bytes": buf_len,
        })
    }
}

pub struct ProcessRegistry {
    running: Mutex<HashMap<String, Arc<ProcessSession>>>,
    finished: Mutex<HashMap<String, Arc<ProcessSession>>>,
}

impl ProcessRegistry {
    pub fn new() -> Self {
        ProcessRegistry {
            running: Mutex::new(HashMap::new()),
            finished: Mutex::new(HashMap::new()),
        }
    }

    pub fn spawn(
        &self,
        command: &str,
        cwd: &str,
    ) -> Result<serde_json::Value, String> {
        self.prune_finished();

        let running_count = self.running.lock()
            .map(|r| r.len())
            .unwrap_or(0);
        if running_count >= MAX_PROCESSES {
            return Err(format!("Max concurrent processes ({MAX_PROCESSES}) reached"));
        }

        let id = format!("proc_{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);

        let shell = if cfg!(target_os = "windows") { "cmd" } else { "sh" };
        let flag = if cfg!(target_os = "windows") { "/C" } else { "-c" };

        let mut child = Command::new(shell)
            .arg(flag)
            .arg(command)
            .current_dir(cwd)
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .stdin(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("Failed to spawn: {e}"))?;

        let pid = child.id();
        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let session = Arc::new(ProcessSession {
            id: id.clone(),
            command: command.to_string(),
            pid,
            started_at: chrono::Utc::now(),
            exited: Arc::new(Mutex::new(false)),
            exit_code: Arc::new(Mutex::new(None)),
            termination_reason: Arc::new(Mutex::new(None)),
            output_buffer: Arc::new(Mutex::new(String::new())),
            finished_at: Arc::new(Mutex::new(None)),
            child: Arc::new(Mutex::new(Some(child))),
            stdin_tx: Arc::new(Mutex::new(stdin)),
        });

        let summary = session.summary();

        // Spawn reader tasks for stdout and stderr
        if let Some(out) = stdout {
            let buf = session.output_buffer.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(out);
                let mut line = String::new();
                loop {
                    line.clear();
                    match reader.read_line(&mut line).await {
                        Ok(0) => break,
                        Ok(_) => append_output(&buf, &line),
                        Err(_) => break,
                    }
                }
            });
        }

        if let Some(err) = stderr {
            let buf = session.output_buffer.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(err);
                let mut line = String::new();
                loop {
                    line.clear();
                    match reader.read_line(&mut line).await {
                        Ok(0) => break,
                        Ok(_) => append_output(&buf, &line),
                        Err(_) => break,
                    }
                }
            });
        }

        // Spawn wait task to detect exit.
        // NOTE: we do NOT .take() the child out of the mutex here — kill() needs access.
        // Instead, we clone the Arc and call wait() while holding the lock briefly
        // only to get a &mut Child, then release.
        let exited_flag = session.exited.clone();
        let exit_code_slot = session.exit_code.clone();
        let termination_slot = session.termination_reason.clone();
        let finished_at_slot = session.finished_at.clone();
        let child_arc = session.child.clone();
        tokio::spawn(async move {
            let mut child_taken = {
                child_arc.lock().unwrap_or_else(|e| e.into_inner()).take()
            };
            if let Some(ref mut c) = child_taken {
                let status = c.wait().await;
                let (code, reason) = match status {
                    Ok(s) => {
                        if let Some(code) = s.code() {
                            (Some(code), "exited".to_string())
                        } else {
                            // Code is None on Unix when terminated by a signal.
                            #[cfg(unix)]
                            {
                                use std::os::unix::process::ExitStatusExt;
                                (s.signal().map(|sig| 128 + sig), "signal".to_string())
                            }
                            #[cfg(not(unix))]
                            {
                                (None, "unknown".to_string())
                            }
                        }
                    }
                    Err(_) => (None, "wait_error".to_string()),
                };
                if let Ok(mut flag) = exited_flag.lock() {
                    *flag = true;
                }
                if let Ok(mut slot) = exit_code_slot.lock() {
                    *slot = code;
                }
                if let Ok(mut slot) = termination_slot.lock() {
                    // Don't overwrite "killed" that was set by an explicit kill().
                    if slot.is_none() {
                        *slot = Some(reason);
                    }
                }
                if let Ok(mut slot) = finished_at_slot.lock() {
                    *slot = Some(std::time::Instant::now());
                }
            }
        });

        if let Ok(mut map) = self.running.lock() {
            map.insert(id, session);
        }

        Ok(summary)
    }

    pub fn list(&self) -> serde_json::Value {
        // Opportunistically reclaim stale finished entries so memory doesn't
        // grow unbounded when nobody calls `spawn`.
        self.prune_finished();

        let mut all: Vec<(i64, serde_json::Value)> = Vec::new();

        if let Ok(map) = self.running.lock() {
            for s in map.values() {
                let ts = s.started_at.timestamp_millis();
                all.push((ts, s.summary()));
            }
        }
        if let Ok(map) = self.finished.lock() {
            for s in map.values() {
                let ts = s.started_at.timestamp_millis();
                all.push((ts, s.summary()));
            }
        }

        // Newest first for stable, user-friendly ordering.
        all.sort_by(|a, b| b.0.cmp(&a.0));
        let processes: Vec<serde_json::Value> = all.into_iter().map(|(_, v)| v).collect();

        serde_json::json!({ "processes": processes })
    }

    pub fn poll(&self, session_id: &str) -> serde_json::Value {
        if let Some(s) = self.find(session_id) {
            let new_output = {
                let buf = s.output_buffer.lock().unwrap_or_else(|e| e.into_inner());
                let len = buf.len();
                if len > 2000 {
                    let mut start = len - 2000;
                    while start < len && !buf.is_char_boundary(start) {
                        start += 1;
                    }
                    buf[start..].to_string()
                } else {
                    buf.clone()
                }
            };
            let mut info = s.summary();
            if let Some(obj) = info.as_object_mut() {
                obj.insert("new_output".into(), serde_json::Value::String(new_output));
            }
            info
        } else {
            serde_json::json!({"error": format!("Process {session_id} not found")})
        }
    }

    pub fn read_log(&self, session_id: &str, offset: usize, limit: usize) -> serde_json::Value {
        if let Some(s) = self.find(session_id) {
            let buf = s.output_buffer.lock().unwrap_or_else(|e| e.into_inner());
            let lines: Vec<&str> = buf.lines().collect();
            let total = lines.len();
            let start = if offset == 0 && total > limit {
                total - limit
            } else {
                offset.min(total)
            };
            let end = (start + limit).min(total);
            let content: String = lines[start..end].join("\n");
            serde_json::json!({
                "session_id": session_id,
                "total_lines": total,
                "offset": start,
                "lines": end - start,
                "content": content,
            })
        } else {
            serde_json::json!({"error": format!("Process {session_id} not found")})
        }
    }

    pub fn wait_sync(&self, session_id: &str) -> serde_json::Value {
        if let Some(s) = self.find(session_id) {
            s.summary()
        } else {
            serde_json::json!({"error": format!("Process {session_id} not found")})
        }
    }

    pub fn kill(&self, session_id: &str) -> serde_json::Value {
        let Some(s) = self.find(session_id) else {
            return serde_json::json!({
                "error": format!("Process {session_id} not found")
            });
        };

        // Fast-path: already exited, nothing to kill.
        if *s.exited.lock().unwrap_or_else(|e| e.into_inner()) {
            return serde_json::json!({
                "status": "already_exited",
                "session_id": session_id,
            });
        }

        // Try tokio's Child handle first. If the wait task has already taken
        // it out of the mutex, fall back to OS-level kill via PID.
        let mut sent = false;
        if let Ok(mut guard) = s.child.lock() {
            if let Some(ref mut child) = *guard {
                if child.start_kill().is_ok() {
                    sent = true;
                }
            }
        }
        if !sent {
            if let Some(pid) = s.pid {
                #[cfg(unix)]
                unsafe {
                    libc_kill(pid);
                }
                #[cfg(windows)]
                windows_kill(pid);
                #[cfg(not(any(unix, windows)))]
                { let _ = pid; }
            }
        }
        // Do NOT set `exited=true` here — the wait task is the single source
        // of truth for exit state. Setting it prematurely would cause `find`
        // to move the session to `finished` before we actually have the real
        // exit_code and termination_reason. The SIGKILL we just sent will
        // deliver very soon, so the wait task will flip `exited` correctly.

        // Record the explicit kill so the wait task can preserve it.
        if let Ok(mut slot) = s.termination_reason.lock() {
            if slot.is_none() {
                *slot = Some("killed".to_string());
            }
        }
        serde_json::json!({
            "status": "kill_signal_sent",
            "session_id": session_id,
        })
    }

    pub async fn write_stdin(&self, session_id: &str, data: &str) -> serde_json::Value {
        if let Some(s) = self.find(session_id) {
            // Take stdin out of mutex to avoid holding MutexGuard across await
            let mut stdin_opt = {
                match s.stdin_tx.lock() {
                    Ok(mut guard) => guard.take(),
                    Err(_) => None,
                }
            };
            if let Some(ref mut stdin) = stdin_opt {
                use tokio::io::AsyncWriteExt;
                match stdin.write_all(data.as_bytes()).await {
                    Ok(_) => {
                        let _ = stdin.flush().await;
                        // Put stdin back only on success
                        if let Ok(mut guard) = s.stdin_tx.lock() {
                            *guard = stdin_opt;
                        }
                        serde_json::json!({"status": "written", "bytes": data.len()})
                    }
                    Err(e) => {
                        // Don't put broken stdin back — it's unusable
                        serde_json::json!({"error": format!("Write failed: {e}")})
                    }
                }
            } else {
                serde_json::json!({"error": "stdin not available"})
            }
        } else {
            serde_json::json!({"error": format!("Process {session_id} not found")})
        }
    }

    pub async fn submit_stdin(&self, session_id: &str, data: &str) -> serde_json::Value {
        self.write_stdin(session_id, &format!("{data}\n")).await
    }

    pub fn close_stdin(&self, session_id: &str) -> serde_json::Value {
        if let Some(s) = self.find(session_id) {
            if let Ok(mut guard) = s.stdin_tx.lock() {
                *guard = None;
            }
            serde_json::json!({"status": "closed"})
        } else {
            serde_json::json!({"error": format!("Process {session_id} not found")})
        }
    }

    fn find(&self, session_id: &str) -> Option<Arc<ProcessSession>> {
        // Move completed processes from running to finished first
        let mut to_move = Vec::new();
        if let Ok(map) = self.running.lock() {
            for (id, s) in map.iter() {
                if *s.exited.lock().unwrap_or_else(|e| e.into_inner()) {
                    to_move.push(id.clone());
                }
            }
        }
        for id in to_move {
            if let Ok(mut running) = self.running.lock() {
                if let Some(s) = running.remove(&id) {
                    if let Ok(mut finished) = self.finished.lock() {
                        finished.insert(id, s);
                    }
                }
            }
        }

        if let Ok(map) = self.running.lock() {
            if let Some(s) = map.get(session_id) {
                return Some(s.clone());
            }
        }
        if let Ok(map) = self.finished.lock() {
            if let Some(s) = map.get(session_id) {
                return Some(s.clone());
            }
        }
        None
    }

    fn prune_finished(&self) {
        if let Ok(mut map) = self.finished.lock() {
            map.retain(|_, s| {
                s.finished_at.lock()
                    .ok()
                    .and_then(|g| *g)
                    .map(|t| t.elapsed().as_secs() < FINISHED_TTL_SECS)
                    .unwrap_or(true)
            });
        }
    }
}

#[cfg(unix)]
unsafe fn libc_kill(pid: u32) {
    // SIGKILL = 9. Matches tokio's `Child::start_kill` semantics so the two
    // code paths behave the same whether the Child handle is still in the
    // mutex or was already taken by the wait task.
    let ret = unsafe { libc::kill(pid as i32, 9) };
    if ret != 0 {
        tracing::warn!(pid, "libc::kill failed");
    }
}

#[cfg(windows)]
fn windows_kill(pid: u32) {
    // Use `taskkill /PID <pid> /F` as a fallback when tokio's Child is gone.
    // This is synchronous but fast. Errors are logged only.
    match std::process::Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/F"])
        .output()
    {
        Ok(o) if !o.status.success() => {
            tracing::warn!(
                pid,
                stderr = %String::from_utf8_lossy(&o.stderr),
                "taskkill returned non-zero"
            );
        }
        Err(e) => tracing::warn!(pid, error = %e, "taskkill failed to spawn"),
        _ => {}
    }
}

fn append_output(buf: &Mutex<String>, text: &str) {
    if let Ok(mut b) = buf.lock() {
        b.push_str(text);
        if b.len() > MAX_OUTPUT_CHARS {
            let excess = b.len() - MAX_OUTPUT_CHARS;
            // Align drain boundary to next UTF-8 char boundary to avoid panic
            // when the rolling buffer cuts in the middle of a multi-byte char.
            let mut cut = excess;
            while cut < b.len() && !b.is_char_boundary(cut) {
                cut += 1;
            }
            b.drain(..cut);
        }
    }
}
