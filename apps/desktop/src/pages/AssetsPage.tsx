import { useEffect, useState } from "react"
import { useAssetStore } from "@/stores/assetStore"
import { listen } from "@tauri-apps/api/event"

import { AssetList } from "@/components/assets/AssetList"
import { AssetSidebar } from "@/components/assets/AssetSidebar"

export default function AssetsPage() {
  const { importFiles } = useAssetStore()
  const [isDragging, setIsDragging] = useState(false)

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

  return (
    <div className="flex h-full w-full overflow-hidden bg-background">
      <AssetSidebar />
      <div className="relative flex-1 overflow-hidden">
        {isDragging && (
          <div className="absolute inset-0 z-50 m-4 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-background/80 backdrop-blur-sm">
            <div className="text-2xl font-semibold text-primary">
              拖拽文件以导入
            </div>
          </div>
        )}
        <AssetList />
      </div>
    </div>
  )
}
