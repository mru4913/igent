//! Agent main loop: think → act → observe.
//!
//! Design principles:
//! 1. IterationBudget: hard cap on LLM calls to prevent runaway loops
//! 2. CancellationToken: user can interrupt mid-stream via tokio::select!
//! 3. Structured error classification with jittered backoff
//! 4. Hallucinated tool names: inject error message, let model self-correct
//! 5. Always prefer streaming
//! 6. Interruptible retry sleeps (split into 200ms segments)
//! 7. Shell safety: safe commands auto-execute, dangerous require approval

use crate::context::db::SqliteStore;
use crate::context::traits::MemoryStore;
use crate::core::compressor::ContextCompressor;
use crate::core::session::{self, ActiveSession};
use crate::types::ipc::{AgentSettings, Message, ToolCall as IpcToolCall};
use crate::error::classifier;
use crate::error::{IgentError, Result};
use crate::services::api::{LlmClient, LlmResponse};
use crate::state::metering;
use crate::tools::approval::{self, ApprovalGate};
use crate::tools::{ToolContext, ToolRegistry};
use crate::types::ipc::{AgentEventPayload, AgentStatus};
use std::sync::Arc;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

/// Absolute hard ceiling — even if the user sets `agent.maxIterations` higher
/// in settings.json, we never exceed this.
const HARD_MAX_ITERATIONS: u32 = 200;

const MAX_RETRIES: u32 = 5;
const BACKOFF_BASE_SECS: f64 = 2.0;
const BACKOFF_MAX_SECS: f64 = 60.0;
const TOOL_TIMEOUT_SECS: u64 = 60;
const INTERACTIVE_TOOL_TIMEOUT_SECS: u64 = 180;
const SLEEP_CHUNK_MS: u64 = 200;

/// Run the agent loop for a single user message.
///
/// Emits `AgentEventPayload` events via `event_tx` for the frontend to consume.
/// The loop runs until:
/// - LLM returns a final message (no tool calls)
/// - MAX_ITERATIONS is reached
/// - CancellationToken is cancelled (user interrupt)
/// - An unrecoverable error occurs
pub async fn run(
    user_message: &str,
    session_key: &str,
    llm: Arc<dyn LlmClient>,
    tools: Arc<ToolRegistry>,
    session_store: Arc<SqliteStore>,
    memory_store: Arc<dyn MemoryStore>,
    event_tx: mpsc::Sender<AgentEventPayload>,
    cancel: CancellationToken,
    agent_settings: AgentSettings,
    approval_gate: Arc<ApprovalGate>,
    working_directory: String,
) -> Result<()> {
    let tool_ctx = ToolContext {
        working_directory: working_directory.clone(),
    };

    let mut session = ActiveSession::load(
        session_key,
        session_store.as_ref(),
        memory_store.as_ref(),
        agent_settings.context_window_messages,
    )
    .await?;

    // Inject working directory into system prompt so LLM knows the context
    if !working_directory.is_empty() {
        session.system_prompt.push_str(&format!(
            "\n\n---\n\n当前工作目录: {working_directory}\n文件操作的相对路径将基于此目录解析。shell 命令默认在此目录执行。"
        ));
    }

    // Append user message to session
    session
        .add_user_message(user_message, session_store.as_ref())
        .await?;

    emit(&event_tx, AgentEventPayload::StatusChange {
        status: AgentStatus::Thinking,
    });

    let tool_schemas = tools.list_schemas();
    let tools_arg = if tool_schemas.is_empty() {
        None
    } else {
        Some(tool_schemas)
    };

    // User-configurable iteration limit, clamped to the hard ceiling.
    let max_iterations = agent_settings.max_iterations.min(HARD_MAX_ITERATIONS).max(1);

    let mut compressor = ContextCompressor::new(agent_settings.context_window_messages);
    let mut iteration = 0u32;
    let mut retry_count = 0u32;

    loop {
        // Pre-LLM compression check
        if compressor.should_compress(session.messages.len()) {
            emit(&event_tx, AgentEventPayload::Thought {
                content: "对话接近上下文窗口限制，正在压缩…".into(),
            });
            match compressor.compress(&mut session.messages, llm.as_ref()).await {
                Ok(removed) if removed > 0 => {
                    tracing::info!(removed, "Pre-call context compression");
                }
                Ok(_) => {}
                Err(e) => {
                    tracing::warn!(error = %e, "Compressor failed, falling back to truncation");
                    truncate_preserving_pairs(&mut session.messages);
                }
            }
        }

        if iteration >= max_iterations {
            emit(&event_tx, AgentEventPayload::Error {
                message: format!("Max iterations ({max_iterations}) reached"),
                user_message: IgentError::MaxIterationsReached { max: max_iterations }
                    .to_user_message(),
            });
            return Err(IgentError::MaxIterationsReached { max: max_iterations });
        }

        iteration += 1;
        tracing::debug!(iteration, max_iterations, "Agent loop iteration");

        let llm_messages = session.build_llm_messages();

        let tx_clone = event_tx.clone();
        let on_token: Box<dyn Fn(String) + Send + 'static> = Box::new(move |token: String| {
            let _ = tx_clone.try_send(AgentEventPayload::Token {
                content: token,
            });
        });

        let tools_ref = tools_arg.as_deref();
        let response = tokio::select! {
            biased;
            _ = cancel.cancelled() => {
                emit(&event_tx, AgentEventPayload::StatusChange {
                    status: AgentStatus::Idle,
                });
                return Err(IgentError::Cancelled);
            }
            r = llm.chat_stream(&llm_messages, tools_ref, on_token) => r,
        };

        // Structured error recovery via classifier
        let response = match response {
            Ok(r) => {
                retry_count = 0;
                compressor.reset_attempts();
                r
            }
            Err(e) => {
                let classified = classifier::classify(&e);
                tracing::warn!(
                    reason = ?classified.reason,
                    retryable = classified.retryable,
                    should_compress = classified.should_compress,
                    retry_count,
                    "LLM error classified"
                );

                if classified.should_compress {
                    emit(&event_tx, AgentEventPayload::Thought {
                        content: "上下文过长，正在压缩历史消息…".into(),
                    });
                    match compressor.compress(&mut session.messages, llm.as_ref()).await {
                        Ok(removed) if removed > 0 => {
                            tracing::info!(removed, "Compressed context on overflow error");
                            retry_count += 1;
                            continue;
                        }
                        _ => {
                            let removed = truncate_preserving_pairs(&mut session.messages);
                            if removed > 0 {
                                tracing::info!(removed, "Fallback: truncated messages");
                                retry_count += 1;
                                continue;
                            }
                        }
                    }
                    emit_error(&event_tx, &e);
                    return Err(e);
                }

                if classified.retryable {
                    retry_count += 1;
                    if retry_count > MAX_RETRIES {
                        emit_error(&event_tx, &e);
                        return Err(e);
                    }
                    let delay = classified.delay.unwrap_or_else(|| {
                        classifier::jittered_backoff(retry_count, BACKOFF_BASE_SECS, BACKOFF_MAX_SECS)
                    });
                    emit(&event_tx, AgentEventPayload::Thought {
                        content: format!(
                            "{:?}: 第 {retry_count} 次重试，等待 {:.1}s",
                            classified.reason,
                            delay.as_secs_f64()
                        ),
                    });
                    tracing::warn!(retry = retry_count, delay_ms = delay.as_millis(), "Retrying");

                    // Interruptible sleep: split into small chunks so cancel is responsive
                    if interruptible_sleep(delay, &cancel).await {
                        emit(&event_tx, AgentEventPayload::StatusChange {
                            status: AgentStatus::Idle,
                        });
                        return Err(IgentError::Cancelled);
                    }
                    continue;
                }

                // Non-retryable
                emit_error(&event_tx, &e);
                return Err(e);
            }
        };

        // Record token usage
        if let Ok(db_guard) = session_store.connection().lock() {
            let _ = metering::record_usage(
                &db_guard,
                llm.model(),
                response.prompt_tokens(),
                response.completion_tokens(),
            );
        }
        compressor.update_from_usage(response.prompt_tokens(), response.completion_tokens());

        // Persist assistant message
        let assistant_msg = session
            .add_assistant_message(&response, llm.model(), session_store.as_ref())
            .await?;

        match response {
            LlmResponse::Message { content, .. } => {
                // Final response — emit and break
                emit(&event_tx, AgentEventPayload::Response {
                    content,
                    message_id: assistant_msg.id,
                });
                emit(&event_tx, AgentEventPayload::StatusChange {
                    status: AgentStatus::Idle,
                });
                tracing::info!(iterations = iteration, "Agent loop complete");
                break;
            }

            LlmResponse::ToolCalls { calls, .. } => {
                for call in &calls {
                    emit(&event_tx, AgentEventPayload::ToolCall {
                        id: call.id.clone(),
                        name: call.name.clone(),
                        args: call.arguments.clone(),
                    });

                    // Hallucination guard
                    if !tools.is_registered(&call.name) {
                        tracing::warn!(tool_name = call.name, "Model called unregistered tool");
                        let error_msg = format!(
                            "Tool '{}' does not exist. Available tools: [{}]",
                            call.name,
                            tools
                                .list_schemas()
                                .iter()
                                .filter_map(|s| s["function"]["name"].as_str())
                                .collect::<Vec<_>>()
                                .join(", ")
                        );
                        session
                            .add_tool_result(&call.id, &call.name, &error_msg, session_store.as_ref())
                            .await?;
                        continue;
                    }

                    // Fine-grained approval: shell uses command-level classification
                    let needs_approval = if call.name == "shell" {
                        let cmd = call.arguments["command"].as_str().unwrap_or("");
                        crate::tools::shell::command_requires_approval(cmd)
                    } else {
                        tools.requires_approval(&call.name)
                    };

                    if needs_approval {
                        emit(&event_tx, AgentEventPayload::ApprovalRequest {
                            tool_call: IpcToolCall {
                                id: call.id.clone(),
                                name: call.name.clone(),
                                arguments: call.arguments.clone(),
                            },
                        });

                        let rx = approval_gate.request(&call.id).await;
                        let approved = approval::wait_for_approval(rx, 120).await.unwrap_or(false);

                        if !approved {
                            tracing::info!(tool_name = call.name, "User denied tool execution");
                            let denied_msg = "User denied tool execution.";
                            session
                                .add_tool_result(&call.id, &call.name, denied_msg, session_store.as_ref())
                                .await?;
                            emit(&event_tx, AgentEventPayload::ToolResult {
                                id: call.id.clone(),
                                result: denied_msg.into(),
                            });
                            continue;
                        }
                    }

                    let timeout = if call.name == "clarify" {
                        INTERACTIVE_TOOL_TIMEOUT_SECS
                    } else {
                        TOOL_TIMEOUT_SECS
                    };

                    let result = tokio::time::timeout(
                        std::time::Duration::from_secs(timeout),
                        tools.execute(&call.name, call.arguments.clone(), &tool_ctx),
                    )
                    .await;

                    let result_str = match result {
                        Ok(Ok(s)) => s,
                        Ok(Err(e)) => {
                            tracing::warn!(tool_name = call.name, error = %e, "Tool failed");
                            format!("Error: {e}")
                        }
                        Err(_) => {
                            tracing::warn!(tool_name = call.name, timeout_secs = timeout, "Tool timed out");
                            format!("Error: tool '{}' timed out after {timeout}s", call.name)
                        }
                    };

                    emit(&event_tx, AgentEventPayload::ToolResult {
                        id: call.id.clone(),
                        result: result_str.clone(),
                    });

                    session
                        .add_tool_result(&call.id, &call.name, &result_str, session_store.as_ref())
                        .await?;
                }
            }
        }
    }

    // Auto-title: if session has no title yet, generate one asynchronously
    if session.session.title.is_none() || session.session.title.as_deref() == Some("") {
        let title_llm = llm.clone();
        let title_session = session.session.clone();
        let title_messages = session.messages.clone();
        let title_store = session_store.clone();
        let title_tx = event_tx.clone();

        tokio::spawn(async move {
            match session::auto_title(
                &title_session,
                &title_messages,
                title_llm,
                title_store.as_ref(),
            )
            .await
            {
                Ok(title) if !title.is_empty() => {
                    let _ = title_tx
                        .send(AgentEventPayload::SessionTitleChanged {
                            session_id: title_session.id.clone(),
                            title,
                        })
                        .await;
                }
                Ok(_) => {}
                Err(e) => {
                    tracing::warn!(error = %e, "Auto-title generation failed");
                }
            }
        });
    }

    Ok(())
}

/// Sleep for `duration` in small chunks, checking the cancel token between each.
/// Returns `true` if cancelled during sleep.
async fn interruptible_sleep(duration: std::time::Duration, cancel: &CancellationToken) -> bool {
    let chunk = std::time::Duration::from_millis(SLEEP_CHUNK_MS);
    let mut remaining = duration;
    while remaining > std::time::Duration::ZERO {
        let sleep_time = remaining.min(chunk);
        tokio::select! {
            biased;
            _ = cancel.cancelled() => return true,
            _ = tokio::time::sleep(sleep_time) => {},
        }
        remaining = remaining.saturating_sub(sleep_time);
    }
    false
}

fn emit(tx: &mpsc::Sender<AgentEventPayload>, event: AgentEventPayload) {
    let _ = tx.try_send(event);
}

fn emit_error(tx: &mpsc::Sender<AgentEventPayload>, error: &IgentError) {
    emit(
        tx,
        AgentEventPayload::Error {
            message: error.to_string(),
            user_message: error.to_user_message(),
        },
    );
    emit(
        tx,
        AgentEventPayload::StatusChange {
            status: AgentStatus::Idle,
        },
    );
}

/// Truncate the oldest messages while preserving tool_call/tool result pairs.
/// Finds the first `role=user` boundary after removing ~25% of messages,
/// ensuring we never split an assistant(tool_calls) from its tool(result) responses.
/// Returns the number of messages removed, or 0 if truncation is not possible.
fn truncate_preserving_pairs(messages: &mut Vec<Message>) -> usize {
    use crate::types::ipc::MessageRole;

    if messages.len() <= 4 {
        return 0;
    }

    let target = messages.len() / 4;

    // Scan forward from `target` to find the first `role=user` boundary.
    let mut cut_at = target;
    while cut_at < messages.len() - 2 {
        if messages[cut_at].role == MessageRole::User {
            break;
        }
        cut_at += 1;
    }

    if cut_at >= messages.len() - 2 {
        return 0;
    }

    messages.drain(0..cut_at);
    cut_at
}
