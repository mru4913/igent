import React from 'react';
import { Sidebar } from '@/components/chat/Sidebar';
import { ChatLayout } from '@/components/chat/ChatLayout';
import { Menu } from '@/components/menu';
import { Separator } from '@/components/ui/separator';
import { useChatStore } from '@/stores/chatStore';

export default function ChatPage() {
  const { sessions, currentSessionId } = useChatStore();
  const activeSession = sessions.find(s => s.id === currentSessionId);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Sidebar */}
      <Sidebar />

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden h-full">
        {/* Header - could be extracted */}
        <header className="h-10 border-b flex items-center px-4 justify-between bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-10 shrink-0">
          <div className="font-semibold text-sm">{activeSession?.title || "Igent 对话"}</div>
          <div className="flex items-center gap-2">
             {/* Settings or other top bar items can go here */}
          </div>
        </header>

        {/* Chat Area */}
        <div className="flex-1 overflow-hidden">
            <ChatLayout />
        </div>
      </main>
    </div>
  );
}
