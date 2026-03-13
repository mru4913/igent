import React from 'react';
import { useChatStore } from '@/stores/chatStore';
import { MessageList } from './MessageList';
import { Composer } from './Composer';

export function ChatLayout() {
  const { currentSessionId, sessions, createSession } = useChatStore();

  // Create a session if none exists
  React.useEffect(() => {
    // Only add a session if we truly have no sessions and we are ready to interact
    // Checking sessions.length to avoid infinite loops if createSession doesn't persist immediately or something
    if (sessions.length === 0) {
      createSession();
    }
  }, [sessions.length, createSession]);

  const currentSession = sessions.find(s => s.id === currentSessionId);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden relative bg-background/50">
        {currentSession ? (
          <>
            <div className="flex-1 overflow-hidden relative flex flex-col">
              <MessageList session={currentSession} />
            </div>
            <div className="pt-2">
              <Composer />
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center text-muted-foreground flex-col gap-2">
            <p>选择或创建一个对话以开始</p>
          </div>
        )}
    </div>
  );
}
