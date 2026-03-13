export type Role = 'user' | 'assistant' | 'system';

export type MessageStatus = 'pending' | 'streaming' | 'success' | 'error';

export interface MessageContent {
  type: 'text' | 'image' | 'file';
  text?: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
}

export interface Message {
  id: string;
  role: Role;
  content: string; // Keeping string for backward compatibility/simplicity, but could be MessageContent[]
  timestamp: number;
  status: MessageStatus;
  model?: string;
}

export interface Session {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
  model: string;
  assistantId?: string;
}

export interface Assistant {
  id: string;
  name: string;
  description?: string;
  model: string;
  systemPrompt?: string;
  avatar?: string;
}

export interface ChatState {
  sessions: Session[];
  currentSessionId: string | null;
  input: string;
  isLoading: boolean;

  // Actions
  addSession: (assistantId?: string) => string;
  deleteSession: (id: string) => void;
  selectSession: (id: string) => void;
  updateSessionTitle: (id: string, title: string) => void;
  addMessage: (sessionId: string, message: Omit<Message, 'id' | 'timestamp' | 'status'>) => void;
  updateMessage: (sessionId: string, messageId: string, updates: Partial<Message>) => void;
  setInput: (input: string) => void;
  setLoading: (loading: boolean) => void;
  clearSession: (sessionId: string) => void;
  sendMessage: (content: string) => Promise<void>;
}
