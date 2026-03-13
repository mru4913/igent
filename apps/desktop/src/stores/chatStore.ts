import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Session, Message } from '../types/chat';
import { webSocketService } from '../services/websocket/websocketService';

interface ChatState {
  sessions: Session[];
  currentSessionId: string | null;
  isLoading: boolean;
  input: string;

  // Session Actions
  createSession: (title?: string, model?: string) => string;
  selectSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => void;
  updateSessionTitle: (sessionId: string, title: string) => void;

  // Message Actions
  addMessage: (sessionId: string, message: Omit<Message, 'id' | 'timestamp'>) => void;
  updateMessage: (sessionId: string, messageId: string, updates: Partial<Message>) => void;
  clearMessages: (sessionId: string) => void;

  // App Actions
  initialize: () => void;
  sendMessage: (content: string) => Promise<void>;
  setLoading: (loading: boolean) => void;
  setInput: (input: string) => void;
}

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      sessions: [],
      currentSessionId: null,
      isLoading: false,
      input: '',

      initialize: () => {
        webSocketService.connect();
        webSocketService.addMessageHandler((message: string) => {
          const state = get();
          if (state.currentSessionId) {
            state.addMessage(state.currentSessionId, {
              role: 'assistant',
              content: message,
              status: 'success',
              model: 'gpt-4o'
            });
            set({ isLoading: false });
          }
        });
      },

      sendMessage: async (content: string) => {
        const state = get();
        if (!state.currentSessionId) return;

        // Add user message
        state.addMessage(state.currentSessionId, {
          role: 'user',
          content,
          status: 'success'
        });

        set({ isLoading: true });
        webSocketService.sendMessage(content);
      },

      setLoading: (loading) => set({ isLoading: loading }),
      setInput: (input) => set({ input }),

      createSession: (title = '新对话', model = 'gpt-4o') => {
        const id = crypto.randomUUID();
        const newSession: Session = {
          id,
          title,
          model,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [],
        };

        set((state) => ({
          sessions: [newSession, ...state.sessions],
          currentSessionId: id,
        }));

        return id;
      },

      selectSession: (sessionId) => {
        set({ currentSessionId: sessionId });
      },

      deleteSession: (sessionId) => {
        set((state) => {
          const newSessions = state.sessions.filter((s) => s.id !== sessionId);
          return {
            sessions: newSessions,
            currentSessionId: state.currentSessionId === sessionId
              ? (newSessions.length > 0 ? newSessions[0].id : null)
              : state.currentSessionId,
          };
        });
      },

      updateSessionTitle: (sessionId, title) => {
        set((state) => ({
          sessions: state.sessions.map((s) =>
            s.id === sessionId ? { ...s, title, updatedAt: Date.now() } : s
          ),
        }));
      },

      addMessage: (sessionId, message) => {
        const newMessage: Message = {
          ...message,
          id: crypto.randomUUID(),
          timestamp: Date.now(),
        };

        set((state) => ({
          sessions: state.sessions.map((s) => {
            if (s.id === sessionId) {
              return {
                ...s,
                messages: [...s.messages, newMessage],
                updatedAt: Date.now(),
              };
            }
            return s;
          }),
        }));
      },

      updateMessage: (sessionId, messageId, updates) => {
        set((state) => ({
          sessions: state.sessions.map((s) => {
            if (s.id === sessionId) {
              return {
                ...s,
                messages: s.messages.map((m) =>
                  m.id === messageId ? { ...m, ...updates } : m
                ),
              };
            }
            return s;
          }),
        }));
      },

      clearMessages: (sessionId) => {
        set((state) => ({
          sessions: state.sessions.map((s) =>
            s.id === sessionId ? { ...s, messages: [], updatedAt: Date.now() } : s
          ),
        }));
      },
    }),
    {
      name: 'chat-storage',
      partialize: (state) => ({
        sessions: state.sessions,
        currentSessionId: state.currentSessionId,
      }),
    }
  )
);
