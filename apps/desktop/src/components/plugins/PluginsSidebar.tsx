import React, { useEffect, useState } from "react"
import { Grid, Server, Sparkles } from "lucide-react"

import { cn } from "@/lib/utils"
import { ScrollArea } from "@/components/ui/scroll-area"

export type PluginFilter = "all" | "mcp" | "skill"

interface CategoryItem {
  id: PluginFilter
  label: string
  icon: React.ReactNode
}

const categories: CategoryItem[] = [
  { id: "all", label: "全部", icon: <Grid className="h-4 w-4" /> },
  { id: "mcp", label: "MCPs", icon: <Server className="h-4 w-4" /> },
  { id: "skill", label: "Skills", icon: <Sparkles className="h-4 w-4" /> },
]

interface PluginsSidebarProps {
  activeFilter: PluginFilter
  onFilterChange: (filter: PluginFilter) => void
  counts: Record<PluginFilter, number>
}

export function PluginsSidebar({
  activeFilter,
  onFilterChange,
  counts,
}: PluginsSidebarProps) {
  const [width, setWidth] = useState(160)
  const [isResizing, setIsResizing] = useState(false)

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return
      const newWidth = e.clientX - 50
      if (newWidth >= 160 && newWidth <= 400) {
        setWidth(newWidth)
      }
    }

    const handleMouseUp = () => {
      setIsResizing(false)
      document.body.style.cursor = "default"
    }

    if (isResizing) {
      window.addEventListener("mousemove", handleMouseMove)
      window.addEventListener("mouseup", handleMouseUp)
      document.body.style.cursor = "col-resize"
    }

    return () => {
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handleMouseUp)
    }
  }, [isResizing])

  return (
    <div
      style={{ width }}
      className="group/sidebar relative flex h-full shrink-0 flex-col border-r bg-background"
    >
      <div className="p-4 pb-2">
        <h2 className="px-2 text-sm font-semibold text-foreground">插件</h2>
      </div>

      <ScrollArea className="w-full flex-1">
        <div className="flex flex-col gap-0.5 px-2 pb-2">
          {categories.map((category) => (
            <button
              key={category.id}
              onClick={() => onFilterChange(category.id)}
              className={cn(
                "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                activeFilter === category.id
                  ? "bg-accent font-medium text-accent-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              )}
            >
              <div className="flex items-center gap-2 truncate">
                {category.icon}
                <span className="truncate">{category.label}</span>
              </div>
              <span className="ml-2 text-xs opacity-70">
                {counts[category.id]}
              </span>
            </button>
          ))}
        </div>
      </ScrollArea>

      <div
        className="absolute right-[-2px] top-0 z-50 h-full w-[4px] cursor-col-resize transition-colors hover:bg-primary/20 active:bg-primary/40"
        onMouseDown={(e) => {
          e.preventDefault()
          setIsResizing(true)
        }}
      />
    </div>
  )
}
