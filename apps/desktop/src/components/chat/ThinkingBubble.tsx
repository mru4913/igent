import * as React from "react"
import { Brain, ChevronDown, ChevronRight } from "lucide-react"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"

interface ThinkingBubbleProps {
  content: string
  defaultOpen?: boolean
}

export function ThinkingBubble({ content, defaultOpen = false }: ThinkingBubbleProps) {
  const [isOpen, setIsOpen] = React.useState(defaultOpen)

  if (!content) return null

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      className="w-full my-2 border rounded-lg bg-muted/30"
    >
      <CollapsibleTrigger asChild>
        <button className="flex items-center gap-2 w-full px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors text-left select-none">
          <Brain className="h-3.5 w-3.5" />
          <span>Thinking Process</span>
          <div className="ml-auto">
             {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </div>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="px-4 pb-4 pt-0 text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed border-t border-border/50 bg-muted/20 rounded-b-lg p-3 font-mono">
          {content}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
