import { useState } from "react"
import { History, Settings2 } from "lucide-react"

import { ChatHistoryPanel } from "@/components/chat/ChatHistoryPanel"
import { ChatLayout } from "@/components/chat/ChatLayout"
import { useNavigationStore } from "@/stores/navigationStore"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"

interface NavbarIconButtonProps {
  icon: React.ElementType
  label: string
  onClick?: () => void
  isActive?: boolean
}

function NavbarIconButton({
  icon: Icon,
  label,
  onClick,
  isActive,
}: NavbarIconButtonProps) {
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClick}
            className={cn(
              "h-8 w-8 rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
              isActive && "bg-accent text-accent-foreground"
            )}
          >
            <Icon className="h-4 w-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6} className="text-xs">
          {label}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

function ChatTopBar({
  onOpenHistory,
}: {
  onOpenHistory: () => void
}) {
  const { setCurrentPage } = useNavigationStore()

  return (
    <header className="z-10 flex h-10 shrink-0 items-center justify-end gap-1 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <NavbarIconButton
        icon={History}
        label="聊天历史"
        onClick={onOpenHistory}
      />
      <NavbarIconButton
        icon={Settings2}
        label="设置"
        onClick={() => setCurrentPage("settings")}
      />
    </header>
  )
}

export default function ChatPage() {
  const [historyOpen, setHistoryOpen] = useState(false)

  return (
    <div className="flex h-full w-full overflow-hidden bg-background text-foreground">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <ChatTopBar onOpenHistory={() => setHistoryOpen(true)} />
        <div className="flex-1 overflow-hidden">
          <ChatLayout />
        </div>
      </div>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="flex h-[80vh] max-h-[700px] w-[680px] max-w-[90vw] flex-col gap-0 p-0">
          <DialogHeader className="border-b px-4 py-3">
            <DialogTitle className="text-sm font-semibold">
              聊天历史
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-hidden">
            <ChatHistoryPanel />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
