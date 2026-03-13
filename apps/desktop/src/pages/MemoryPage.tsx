import MemorySidebar from "@/components/memory/MemorySidebar"
import MemoryEditor from "@/components/memory/MemoryEditor"
import ErrorBoundary from "@/components/common/ErrorBoundary"

export default function MemoryPage() {
  return (
    <ErrorBoundary>
      <div className="flex h-full">
        <ErrorBoundary>
          <MemorySidebar />
        </ErrorBoundary>
        <ErrorBoundary>
          <MemoryEditor />
        </ErrorBoundary>
      </div>
    </ErrorBoundary>
  )
}
