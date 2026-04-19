export type Role = "user" | "assistant" | "system" | "tool"

export type MessageStatus = "pending" | "streaming" | "success" | "error"

export type MessageType = "message" | "divider"

export interface ToolCall {
  id: string
  name: string
  arguments: unknown
}

export type ActivityType =
  | "thinking"
  | "tool_call"
  | "tool_result"
  | "approval"
  | "clarify"

export type ApprovalStatus = "pending" | "approved" | "denied"
export type ClarifyStatus = "pending" | "answered"

export interface AgentActivity {
  type: ActivityType
  id: string
  content?: string
  toolName?: string
  toolArgs?: unknown
  result?: string
  status?: ApprovalStatus
  toolCall?: ToolCall
  question?: string
  choices?: string[]
  response?: string
  clarifyStatus?: ClarifyStatus
  startedAt?: number
  completedAt?: number
}

export interface Message {
  id: string
  role: Role
  content?: string | null
  timestamp: number
  status: MessageStatus
  type?: MessageType
  model?: string
  finishReason?: string
  toolCalls?: ToolCall[]
  toolCallId?: string
  toolName?: string
  activities?: AgentActivity[]
}

export interface Session {
  id: string
  title: string
  messages: Message[]
  createdAt: number
  updatedAt: number
  model: string
}

// Mirrors Rust AgentEventPayload (serde tag = "type", rename_all = "snake_case")
export type AgentEvent =
  | { type: "token"; content: string }
  | { type: "thought"; content: string }
  | { type: "tool_call"; id: string; name: string; args: unknown }
  | { type: "tool_result"; id: string; result: string }
  | { type: "approval_request"; tool_call: ToolCall }
  | { type: "clarify_request"; id: string; question: string; choices: string[] | null }
  | { type: "emotion"; name: string; intensity: number }
  | { type: "status_change"; status: AgentStatus }
  | { type: "response"; content: string; message_id: string }
  | { type: "error"; message: string; user_message: string }
  | { type: "session_title_changed"; session_id: string; title: string }

export type AgentStatus = "idle" | "listening" | "thinking" | "speaking"

// Rust ChatSendResponse shape
export interface ChatSendResponse {
  sessionId: string
}

// Rust chat_new_session response
export interface NewSessionResponse {
  sessionId: string
}
