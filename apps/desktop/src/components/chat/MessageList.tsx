import React from 'react';
import { cn } from '@/lib/utils';
import { Session } from '@/types/chat';
import { MessageItem } from './MessageItem';
import { ScrollArea } from '@/components/ui/scroll-area';

interface MessageListProps {
  session: Session;
}

export function MessageList({ session }: MessageListProps) {
  const scrollRef = React.useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom
  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [session.messages.length, session.messages[session.messages.length - 1]?.status]);

  return (
    <ScrollArea className="h-full w-full">
      <div className="flex flex-col gap-4 p-4 pb-4 max-w-3xl mx-auto w-full min-h-full">
        {session.messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center h-full min-h-[50vh] text-muted-foreground gap-2">
            <div className="p-4 rounded-full bg-muted/50">
                <svg
                  className="w-8 h-8 opacity-50"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                  />
                </svg>
            </div>
            <div className="text-center">
                <p className="text-lg font-medium">暂无消息</p>
                <p className="text-sm text-muted-foreground">开始对话以查看内容。</p>
            </div>
          </div>
        ) : (
          session.messages.map((message) => (
            <MessageItem key={message.id} message={message} />
          ))
        )}
        <div ref={scrollRef} className="h-px w-full" />
      </div>
    </ScrollArea>
  );
}
