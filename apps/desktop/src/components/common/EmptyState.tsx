import { MessageSquare } from "lucide-react"

interface EmptyStateProps {
  icon?: React.ReactNode
  title: string
  description?: string
}

export function EmptyState({ icon, title, description }: EmptyStateProps) {
  return (
    <div className="flex h-full flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
      <div className="rounded-full bg-muted/50 p-4">
        {icon ?? <MessageSquare className="h-8 w-8 opacity-50" />}
      </div>
      <div className="text-center">
        <p className="text-sm font-medium">{title}</p>
        {description && (
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        )}
      </div>
    </div>
  )
}
