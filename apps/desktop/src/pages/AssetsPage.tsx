import { useEffect, useMemo, useState } from "react"
import { useAssetStore } from "@/stores/assetStore"
import { listen } from "@tauri-apps/api/event"
import { open } from "@tauri-apps/plugin-dialog"
import { Search, Upload } from "lucide-react"

import { useTopBar } from "@/hooks/useTopBar"
import { ViewToggle, type ViewMode } from "@/components/common/ViewToggle"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { AssetList } from "@/components/assets/AssetList"
import { AssetSidebar } from "@/components/assets/AssetSidebar"

export default function AssetsPage() {
  const { importFiles, searchQuery, setSearchQuery } = useAssetStore()
  const [isDragging, setIsDragging] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>("grid")

  useEffect(() => {
    const unlistenPromise = listen("tauri://drag-enter", () => {
      setIsDragging(true)
    })

    const unlistenLeavePromise = listen("tauri://drag-leave", () => {
      setIsDragging(false)
    })

    const unlistenDropPromise = listen(
      "tauri://drag-drop",
      async (event: any) => {
        setIsDragging(false)
        if (event.payload.paths) {
          await importFiles(event.payload.paths)
        }
      }
    )

    return () => {
      unlistenPromise.then((unlisten) => unlisten())
      unlistenLeavePromise.then((unlisten) => unlisten())
      unlistenDropPromise.then((unlisten) => unlisten())
    }
  }, [importFiles])

  const handleImport = async () => {
    try {
      const selected = await open({
        multiple: true,
        directory: false,
      })
      if (selected) {
        const paths = Array.isArray(selected) ? selected : [selected]
        await importFiles(paths)
      }
    } catch (err) {
      console.error(err)
    }
  }

  const topBarActions = useMemo(
    () => (
      <>
        <ViewToggle mode={viewMode} onChange={setViewMode} />
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="搜索资产..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 w-64 rounded-full border-none bg-muted/50 pl-8 text-xs focus-visible:ring-1"
          />
        </div>
      </>
    ),
    [viewMode, searchQuery, setSearchQuery]
  )

  useTopBar({ title: "资产", actions: topBarActions })

  return (
    <div className="flex h-full w-full overflow-hidden bg-background">
      <AssetSidebar />
      <div className="relative flex flex-1 flex-col overflow-hidden">
        {isDragging && (
          <div className="absolute inset-0 z-50 m-4 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-background/80 backdrop-blur-sm">
            <div className="text-2xl font-semibold text-primary">
              拖拽文件以导入
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 px-4 pt-3 pb-1">
          <Button
            size="sm"
            onClick={handleImport}
            className="h-8 gap-1.5 rounded-full px-3 text-xs font-medium"
          >
            <Upload className="h-3.5 w-3.5" />
            导入
          </Button>
        </div>

        <div className="flex-1 overflow-hidden">
          <AssetList viewMode={viewMode} />
        </div>
      </div>
    </div>
  )
}
