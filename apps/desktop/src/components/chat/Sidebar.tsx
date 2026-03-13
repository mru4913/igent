import React, { useState, useRef, useEffect } from 'react';
import { cn } from '@/lib/utils';
import { Plus, MessageSquare, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useChatStore } from '@/stores/chatStore';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface SessionItemProps {
  session: { id: string; title: string; updatedAt: number };
  isActive: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, newTitle: string) => void;
}

function SessionItem({ session, isActive, onSelect, onDelete, onRename }: SessionItemProps) {
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(session.title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isRenaming && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isRenaming]);

  const handleRenameSubmit = () => {
    if (renameValue.trim()) {
      onRename(session.id, renameValue.trim());
    } else {
      setRenameValue(session.title); // Revert if empty
    }
    setIsRenaming(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleRenameSubmit();
    } else if (e.key === 'Escape') {
      setRenameValue(session.title);
      setIsRenaming(false);
    }
  };

  if (isRenaming) {
    return (
      <div className="px-2 py-1">
        <Input
          ref={inputRef}
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onBlur={handleRenameSubmit}
          onKeyDown={handleKeyDown}
          className="h-8 text-[13px]"
        />
      </div>
    );
  }

  return (
    <div className="group relative">
      <button
        onClick={() => onSelect(session.id)}
        className={cn(
          "flex items-center w-full px-3 py-2 text-[13px] text-left transition-all duration-200 ease-in-out rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isActive
            ? "bg-black/5 dark:bg-white/10 text-primary font-medium"
            : "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 hover:text-foreground"
        )}
      >
        <MessageSquare className={cn(
          "mr-2 h-3.5 w-3.5 shrink-0",
          isActive ? "text-primary" : "text-muted-foreground/70"
        )} />
        <span className="truncate flex-1 pr-6">{session.title || "新对话"}</span>
      </button>

      <div className={cn(
        "absolute right-3 top-1/2 -translate-y-1/2 opacity-0 transition-opacity",
        "group-hover:opacity-100",
        isActive && "opacity-100"
      )}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 hover:bg-background/80 rounded-full transition-all duration-200 ease-in-out"
              onClick={(e) => e.stopPropagation()}
            >
              <MoreHorizontal className="h-3 w-3" />
              <span className="sr-only">菜单</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-32">
            <DropdownMenuItem onClick={(e) => {
              e.stopPropagation();
              setIsRenaming(true);
            }}>
              <Pencil className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
              <span>重命名</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={(e) => {
                e.stopPropagation();
                onDelete(session.id);
              }}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="mr-2 h-3.5 w-3.5" />
              <span>删除</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

export function Sidebar() {
  const { sessions, currentSessionId, createSession, selectSession, deleteSession, updateSessionTitle } = useChatStore();
  const [width, setWidth] = useState(180);
  const [isResizing, setIsResizing] = useState(false);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;

      const newWidth = e.clientX;
      if (newWidth >= 160 && newWidth <= 400) {
        setWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      document.body.style.cursor = 'default';
    };

    if (isResizing) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'col-resize';
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  const handleAddSession = () => {
    createSession();
  };

  return (
    <div
      style={{ width: width }}
      className="group/sidebar relative flex shrink-0 flex-col border-r bg-background h-full"
    >
      <div className="p-3">
        <Button
          onClick={handleAddSession}
          className="w-full justify-start gap-2 shadow-sm bg-background border-[0.5px] border-border/50 hover:bg-accent/50 text-foreground h-10 rounded-full px-4 transition-all duration-200 ease-in-out"
          variant="ghost"
        >
          <Plus className="h-5 w-5 text-muted-foreground" />
          <span className="font-medium text-[13px]">新对话</span>
        </Button>
      </div>

      <ScrollArea className="flex-1 w-full">
        <div className="flex flex-col gap-0.5 pb-2 px-2">
          {sessions.sort((a, b) => b.updatedAt - a.updatedAt).map((session) => (
            <SessionItem
              key={session.id}
              session={session}
              isActive={currentSessionId === session.id}
              onSelect={selectSession}
              onDelete={deleteSession}
              onRename={updateSessionTitle}
            />
          ))}
        </div>
      </ScrollArea>

      {/* Resize Handle */}
      <div
        className="absolute right-[-2px] top-0 h-full w-[4px] cursor-col-resize hover:bg-primary/20 active:bg-primary/40 transition-colors z-50"
        onMouseDown={() => setIsResizing(true)}
      />
    </div>
  );
}
