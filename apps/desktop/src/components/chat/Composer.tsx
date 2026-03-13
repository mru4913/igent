import React, { useState, useRef, useEffect } from 'react';
import { cn } from '@/lib/utils';
import {
  ArrowUp,
  Paperclip,
  Loader2,
  Eraser,
  CirclePlus,
  Globe,
  AtSign,
  Zap,
  Brush,
  Maximize,
  RotateCcw,
  Languages
} from 'lucide-react';
import { useChatStore } from '@/stores/chatStore';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

interface ToolbarButtonProps {
  icon: React.ElementType;
  label: string;
  onClick?: () => void;
  isActive?: boolean;
}

function ToolbarButton({ icon: Icon, label, onClick, isActive }: ToolbarButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClick}
          className={cn(
            "h-8 w-8 rounded-full text-muted-foreground/70 transition-all duration-200 ease-in-out hover:bg-black/5 dark:hover:bg-white/5 hover:text-foreground",
            isActive && "bg-black/5 dark:bg-white/10 text-primary"
          )}
        >
          <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" className="text-xs">{label}</TooltipContent>
    </Tooltip>
  );
}

export function Composer() {
  const { sendMessage, currentSessionId, isLoading, input, setInput } = useChatStore();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
    }
  }, [input]);

  const handleSubmit = async () => {
    if (!input.trim() || !currentSessionId || isLoading) return;

    const userMessageContent = input;
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';

    await sendMessage(userMessageContent);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleClear = () => {
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  return (
    <div className="max-w-3xl mx-auto w-full px-4 mb-2">
      <div className="relative flex flex-col rounded-[17px] border-[0.5px] border-border/40 bg-background/80 backdrop-blur-xl shadow-sm transition-[border-color,box-shadow] duration-200 focus-within:border-primary/20 focus-within:shadow-md focus-within:bg-background/90">
        <Textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入消息..."
          className="min-h-[44px] w-full resize-none border-0 bg-transparent px-4 py-3.5 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 rounded-t-[17px] max-h-[300px] text-base placeholder:text-muted-foreground/50"
          rows={1}
          disabled={isLoading}
        />

        <div className="flex items-center justify-between px-2 pb-2">
          <div className="flex items-center gap-0.5">
            <TooltipProvider delayDuration={300}>
              <ToolbarButton icon={Paperclip} label="附件" />
              <ToolbarButton icon={Eraser} label="清空" onClick={handleClear} />
            </TooltipProvider>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="icon"
              onClick={handleSubmit}
              disabled={!input.trim() || isLoading}
              className={cn(
                "h-8 w-8 shrink-0 rounded-full transition-all duration-200 ease-in-out",
                input.trim()
                  ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:scale-105 active:scale-95"
                  : "bg-muted text-muted-foreground/40 cursor-not-allowed"
              )}
            >
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-5 w-5" strokeWidth={2.5} />}
              <span className="sr-only">发送</span>
            </Button>
          </div>
        </div>
      </div>
      <div className="text-center text-[9px] text-muted-foreground/30 mt-2 font-medium tracking-wide">
        AI 可能会犯错。请核对重要信息。
      </div>
    </div>
  );
}