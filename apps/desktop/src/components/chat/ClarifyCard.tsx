import { useState } from "react"
import { MessageCircleQuestion, Send, Check } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { AgentActivity } from "@/types/chat"
import { useChatStore } from "@/stores/chatStore"

interface ClarifyCardProps {
  activity: AgentActivity
}

export function ClarifyCard({ activity }: ClarifyCardProps) {
  const respondToClarify = useChatStore((s) => s.respondToClarify)
  const [customInput, setCustomInput] = useState("")
  const isPending = activity.clarifyStatus === "pending"

  const handleChoiceClick = (choice: string) => {
    if (!isPending) return
    respondToClarify(activity.id, choice)
  }

  const handleSubmit = () => {
    if (!isPending || !customInput.trim()) return
    respondToClarify(activity.id, customInput.trim())
    setCustomInput("")
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  return (
    <div className="my-1.5 border-l-2 border-blue-500/70 pl-3 py-2">
      <div className="flex items-start gap-2 text-[12px]">
        <MessageCircleQuestion className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-500/70" />
        <div className="min-w-0 flex-1">
          <div className="font-medium text-foreground/80">
            {activity.question}
          </div>

          {isPending ? (
            <>
              {activity.choices && activity.choices.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activity.choices.map((choice) => (
                    <Button
                      key={choice}
                      variant="outline"
                      size="sm"
                      className="h-6 px-2.5 text-[11px]"
                      onClick={() => handleChoiceClick(choice)}
                    >
                      {choice}
                    </Button>
                  ))}
                </div>
              )}
              <div className="mt-2 flex items-center gap-1.5">
                <Input
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="输入自定义回答…"
                  className="h-7 flex-1 text-[11px]"
                />
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 shrink-0"
                  disabled={!customInput.trim()}
                  onClick={handleSubmit}
                >
                  <Send className="h-3 w-3" />
                </Button>
              </div>
            </>
          ) : (
            <div className="mt-1.5 flex items-center gap-1 text-[11px] text-emerald-600/70">
              <Check className="h-3 w-3" />
              <span>回答: {activity.response}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
