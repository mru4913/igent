import React, { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { Message } from '@/types/chat';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { User, Bot, Copy, Check, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CodeBlock } from './CodeBlock';
import { ThinkingBubble } from './ThinkingBubble';

interface MessageItemProps {
  message: Message;
}

export function MessageItem({ message }: MessageItemProps) {
  const isUser = message.role === 'user';
  const isSystem = message.role === 'system';
  const [copied, setCopied] = React.useState(false);

  // Skip system messages for now in the main view
  if (isSystem) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Parse thinking content
  const { thinking, content } = useMemo(() => {
    if (isUser) return { thinking: null, content: message.content };

    // Regex to match <think>...</think> content
    const thinkMatch = /<think>([\s\S]*?)<\/think>/.exec(message.content);
    if (thinkMatch) {
      return {
        thinking: thinkMatch[1],
        content: message.content.replace(thinkMatch[0], '').trim()
      };
    }

    // Handle unclosed tag during streaming (if the message starts with <think> but hasn't closed yet)
    // Note: This is a simple heuristic. It assumes if it starts with <think>, it's all thinking until closed.
    const unclosedThinkMatch = /^<think>([\s\S]*)/.exec(message.content);
    if (unclosedThinkMatch) {
        return {
            thinking: unclosedThinkMatch[1],
            content: '' // Hide content until thought is done
        };
    }

    return { thinking: null, content: message.content };
  }, [message.content, isUser]);

  return (
    <div className={cn("group flex w-full gap-3 py-4", isUser ? "flex-row-reverse" : "flex-row")}>
      <Avatar className="h-8 w-8 shrink-0 mt-0.5 border">
        <AvatarFallback className={cn("text-xs", isUser ? "bg-primary text-primary-foreground" : "bg-muted")}>
          {isUser ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
        </AvatarFallback>
      </Avatar>

      <div className={cn(
        "flex flex-col gap-1 max-w-[85%] min-w-0",
        isUser ? "items-end" : "items-start"
      )}>
        <div className="flex items-center gap-2 mb-0.5 px-1">
            <span className="text-xs font-medium text-foreground">
                {isUser ? 'You' : message.model || 'Assistant'}
            </span>
            <span className="text-[10px] text-muted-foreground">
                {new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
        </div>

        {/* Thinking Bubble */}
        {!isUser && thinking && (
            <ThinkingBubble content={thinking} defaultOpen={message.status === 'streaming'} />
        )}

        {/* Message Bubble */}
        {(content || (!thinking && message.status === 'streaming')) && (
            <div className={cn(
            "rounded-2xl px-4 py-2.5 text-sm relative shadow-sm",
            isUser
                ? "bg-primary text-primary-foreground rounded-tr-sm"
                : "bg-card border text-card-foreground rounded-tl-sm"
            )}>
            {isUser ? (
                <div className="whitespace-pre-wrap break-words leading-relaxed">
                {content}
                </div>
            ) : (
                <div className="prose prose-sm dark:prose-invert max-w-none break-words leading-relaxed">
                <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                    code({className, children, ...props}: any) {
                        const match = /language-(\w+)/.exec(className || '')
                        const isInline = !match && !String(children).includes('\n');

                        if (isInline) {
                            return (
                                <code className={cn("bg-muted/50 px-1.5 py-0.5 rounded-md font-mono text-xs", className)} {...props}>
                                    {children}
                                </code>
                            )
                        }

                        return (
                            <CodeBlock
                                language={match?.[1] || 'text'}
                                value={String(children).replace(/\n$/, '')}
                                className="my-3"
                            />
                        );
                    }
                    }}
                >
                    {content}
                </ReactMarkdown>
                {message.status === 'streaming' && (
                    <span className="inline-block w-2 h-4 ml-1 bg-current animate-pulse align-middle"/>
                )}
                </div>
            )}
            </div>
        )}

        {/* Message Actions */}
        {!isUser && message.status !== 'streaming' && content && (
            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-200 ease-in-out px-1 mt-1">
                <Button variant="ghost" size="icon" className="h-6 w-6 rounded-full transition-all duration-200 ease-in-out" onClick={handleCopy}>
                    {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                </Button>
                <Button variant="ghost" size="icon" className="h-6 w-6 rounded-full transition-all duration-200 ease-in-out">
                    <RefreshCw className="h-3 w-3" />
                </Button>
            </div>
        )}

        {message.status === 'error' && (
            <div className="text-xs text-destructive mt-1 flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-destructive"/>
                Error sending message
            </div>
        )}
      </div>
    </div>
  );
}
