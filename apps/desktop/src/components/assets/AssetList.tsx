import React, { useMemo, useState } from "react"
import { open, save } from "@tauri-apps/plugin-dialog"
import { copyFile } from "@tauri-apps/plugin-fs"
import { format } from "date-fns"
import {
  Download,
  Edit2,
  ExternalLink,
  Eye,
  FileText,
  Film,
  FolderOpen,
  Grid as GridIcon,
  List as ListIcon,
  MoreVertical,
  Music,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react"

import { cn } from "../../lib/utils"
import {
  getAssetUrl,
  openAsset,
  revealAsset,
} from "../../services/assetService"
import { useAssetStore } from "../../stores/assetStore"
import { Asset } from "../../types/asset"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog"
import { Button } from "../ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu"
import { Input } from "../ui/input"

export function AssetList() {
  const {
    assets,
    searchQuery,
    selectedType,
    setSearchQuery,
    importFiles,
    deleteAsset,
    renameAsset,
  } = useAssetStore()
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid")
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null)
  const [previewAsset, setPreviewAsset] = useState<Asset | null>(null)
  const [deleteConfirmation, setDeleteConfirmation] = useState<Asset | null>(
    null
  )
  const [newName, setNewName] = useState("")

  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {
      const matchesType = selectedType === "all" || asset.type === selectedType
      const matchesSearch = asset.name
        .toLowerCase()
        .includes(searchQuery.toLowerCase())
      return matchesType && matchesSearch
    })
  }, [assets, selectedType, searchQuery])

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

  const handleOpenFile = async (path: string) => {
    try {
      await openAsset(path)
    } catch (error) {
      console.error("Failed to open file", error)
    }
  }

  const handleRevealInFinder = async (path: string) => {
    try {
      await revealAsset(path)
    } catch (error) {
      console.error("Failed to reveal file", error)
    }
  }

  const handleExport = async (asset: Asset) => {
    try {
      const selected = await save({
        defaultPath: asset.name,
      })

      if (selected) {
        await copyFile(asset.path, selected)
      }
    } catch (error) {
      console.error("Failed to export file", error)
    }
  }

  const handleDelete = async () => {
    if (deleteConfirmation) {
      await deleteAsset(deleteConfirmation.id)
      setDeleteConfirmation(null)
    }
  }

  const handleRename = async () => {
    if (editingAsset && newName.trim()) {
      await renameAsset(editingAsset.id, newName.trim())
      setEditingAsset(null)
    }
  }

  const formatSize = (bytes: number) => {
    if (bytes === 0) return "0 B"
    const k = 1024
    const sizes = ["B", "KB", "MB", "GB"]
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i]
  }

  const renderIcon = (asset: Asset) => {
    if (asset.type === "image") {
      return (
        <div className="flex h-full w-full items-center justify-center overflow-hidden bg-secondary/50">
          <img
            src={getAssetUrl(asset.path)}
            alt={asset.name}
            className="h-full w-full object-cover transition-transform hover:scale-105"
            loading="lazy"
          />
        </div>
      )
    }

    const Icon =
      asset.type === "video" ? Film : asset.type === "audio" ? Music : FileText

    return (
      <div className="flex h-full w-full items-center justify-center bg-secondary/30 text-muted-foreground/50">
        <Icon className="h-8 w-8" />
      </div>
    )
  }

  const renderPreviewContent = (asset: Asset) => {
    const url = getAssetUrl(asset.path)
    if (asset.type === "image") {
      return (
        <img
          src={url}
          alt={asset.name}
          className="max-h-[70vh] max-w-full rounded-md object-contain"
        />
      )
    }
    if (asset.type === "video") {
      return (
        <video
          src={url}
          controls
          className="max-h-[70vh] max-w-full rounded-md"
        />
      )
    }
    if (asset.type === "audio") {
      return (
        <div className="flex flex-col items-center gap-4 p-8">
          <Music className="h-24 w-24 text-muted-foreground/50" />
          <audio src={url} controls className="w-full min-w-[300px]" />
        </div>
      )
    }
    return (
      <div className="flex flex-col items-center gap-4 p-12 text-muted-foreground">
        <FileText className="h-24 w-24 opacity-50" />
        <p>无法预览此文件类型</p>
        <Button onClick={() => handleOpenFile(asset.path)}>打开文件</Button>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-1 flex-col overflow-hidden bg-background">
      {/* Header */}
      <header className="z-10 flex h-10 shrink-0 items-center justify-between gap-4 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="relative max-w-sm flex-1">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="搜索资产..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 border-none bg-muted/50 pl-8 text-xs focus-visible:ring-1"
          />
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg bg-muted/50 p-0.5">
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "h-6 w-6 rounded-md",
                viewMode === "grid" && "bg-background shadow-sm"
              )}
              onClick={() => setViewMode("grid")}
            >
              <GridIcon className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "h-6 w-6 rounded-md",
                viewMode === "list" && "bg-background shadow-sm"
              )}
              onClick={() => setViewMode("list")}
            >
              <ListIcon className="h-3.5 w-3.5" />
            </Button>
          </div>

          <Button
            size="sm"
            onClick={handleImport}
            className="h-8 gap-1.5 rounded-full px-3 text-xs font-medium transition-all duration-200 ease-in-out"
          >
            <Upload className="h-3.5 w-3.5" />
            导入
          </Button>
        </div>
      </header>

      {/* Content */}
      <div className="flex-1 overflow-auto p-4">
        {filteredAssets.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-muted-foreground">
            <div className="mb-4 rounded-full bg-muted/30 p-4">
              <FolderOpen className="h-8 w-8 opacity-50" />
            </div>
            <p className="text-sm font-medium">未找到资产</p>
            <p className="mb-4 mt-1 text-xs text-muted-foreground">
              拖拽文件到这里或点击导入
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={handleImport}
              className="h-8 gap-2 rounded-full transition-all duration-200 ease-in-out"
            >
              <Plus className="h-3.5 w-3.5" />
              导入文件
            </Button>
          </div>
        ) : (
          <>
            {viewMode === "grid" ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {filteredAssets.map((asset) => (
                  <div
                    key={asset.id}
                    className="group relative cursor-pointer overflow-hidden rounded-xl border bg-card transition-all duration-200 ease-in-out hover:border-primary/20 hover:shadow-md"
                    onDoubleClick={() => handleOpenFile(asset.path)}
                  >
                    <div className="aspect-square bg-muted/10">
                      {renderIcon(asset)}
                    </div>
                    <div className="border-t bg-card/50 p-2.5 backdrop-blur-sm">
                      <div className="flex items-center justify-between gap-2">
                        <div
                          className="truncate text-xs font-medium leading-none"
                          title={asset.name}
                        >
                          {asset.name}
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="-mr-1 h-6 w-6 opacity-0 transition-all duration-200 ease-in-out group-hover:opacity-100 hover:bg-muted"
                            >
                              <MoreVertical className="h-3.5 w-3.5 text-muted-foreground" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            <DropdownMenuItem
                              onClick={() => handleOpenFile(asset.path)}
                            >
                              <ExternalLink className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                              <span className="text-sm">打开</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => setPreviewAsset(asset)}
                            >
                              <Eye className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                              <span className="text-sm">预览</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleRevealInFinder(asset.path)}
                            >
                              <FolderOpen className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                              <span className="text-sm">在访达中显示</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleExport(asset)}
                            >
                              <Download className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                              <span className="text-sm">导出</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                setEditingAsset(asset)
                                setNewName(asset.name)
                              }}
                            >
                              <Edit2 className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                              <span className="text-sm">重命名</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => setDeleteConfirmation(asset)}
                            >
                              <Trash2 className="mr-2 h-3.5 w-3.5" />
                              <span className="text-sm">删除</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-xs text-muted-foreground">
                        <span className="rounded bg-muted/50 px-1.5 py-0.5">
                          {formatSize(asset.size)}
                        </span>
                        <span>{format(asset.createdAt, "M/d")}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border bg-card">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted/30 text-xs font-medium text-muted-foreground">
                    <tr>
                      <th className="w-[40%] px-4 py-2.5 font-medium">名称</th>
                      <th className="w-[15%] px-4 py-2.5 font-medium">类型</th>
                      <th className="w-[15%] px-4 py-2.5 font-medium">大小</th>
                      <th className="w-[20%] px-4 py-2.5 font-medium">
                        添加日期
                      </th>
                      <th className="w-[10%] px-4 py-2.5"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredAssets.map((asset) => (
                      <tr
                        key={asset.id}
                        className="group cursor-pointer transition-colors hover:bg-muted/30"
                        onDoubleClick={() => handleOpenFile(asset.path)}
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex max-w-[300px] items-center gap-3">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted/50">
                              {asset.type === "image" ? (
                                <img
                                  src={getAssetUrl(asset.path)}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                              ) : asset.type === "video" ? (
                                <Film className="h-4 w-4 text-muted-foreground" />
                              ) : asset.type === "audio" ? (
                                <Music className="h-4 w-4 text-muted-foreground" />
                              ) : (
                                <FileText className="h-4 w-4 text-muted-foreground" />
                              )}
                            </div>
                            <span
                              className="truncate text-sm font-medium"
                              title={asset.name}
                            >
                              {asset.name}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-sm capitalize text-muted-foreground">
                          {asset.type}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-sm text-muted-foreground">
                          {formatSize(asset.size)}
                        </td>
                        <td className="px-4 py-2.5 text-sm text-muted-foreground">
                          {format(asset.createdAt, "yyyy/M/d")}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 opacity-0 transition-all duration-200 ease-in-out group-hover:opacity-100"
                              >
                                <MoreVertical className="h-3.5 w-3.5 text-muted-foreground" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-40">
                              <DropdownMenuItem
                                onClick={() => handleOpenFile(asset.path)}
                              >
                                <ExternalLink className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                <span className="text-sm">打开</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => setPreviewAsset(asset)}
                              >
                                <Eye className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                <span className="text-sm">预览</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => handleRevealInFinder(asset.path)}
                              >
                                <FolderOpen className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                <span className="text-sm">
                                  在访达中显示
                                </span>
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => handleExport(asset)}
                              >
                                <Download className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                <span className="text-sm">导出</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => {
                                  setEditingAsset(asset)
                                  setNewName(asset.name)
                                }}
                              >
                                <Edit2 className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                <span className="text-sm">重命名</span>
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setDeleteConfirmation(asset)}
                              >
                                <Trash2 className="mr-2 h-3.5 w-3.5" />
                                <span className="text-sm">删除</span>
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {/* Rename Dialog */}
      <Dialog
        open={!!editingAsset}
        onOpenChange={(open) => !open && setEditingAsset(null)}
      >
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>重命名资产</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="输入新名称"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleRename()
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingAsset(null)}>
              取消
            </Button>
            <Button onClick={handleRename}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={!!deleteConfirmation}
        onOpenChange={(open) => !open && setDeleteConfirmation(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除？</AlertDialogTitle>
            <AlertDialogDescription>
              此操作将永久删除 "{deleteConfirmation?.name}"。此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Preview Dialog */}
      <Dialog
        open={!!previewAsset}
        onOpenChange={(open) => !open && setPreviewAsset(null)}
      >
        <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden border-none bg-background/95 p-0 shadow-2xl backdrop-blur-xl sm:max-w-4xl">
          <div className="flex items-center justify-between border-b bg-muted/20 px-4 py-3">
            <div className="flex-1 truncate pr-4 font-medium">
              {previewAsset?.name}
            </div>
            <DialogClose asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full hover:bg-accent"
              >
                <X className="h-4 w-4" />
              </Button>
            </DialogClose>
          </div>
          <div className="flex min-h-[300px] flex-1 items-center justify-center bg-muted/30 p-4">
            {previewAsset && renderPreviewContent(previewAsset)}
          </div>
          <div className="flex items-center justify-between border-t bg-muted/20 px-4 py-3">
            <div className="text-xs text-muted-foreground">
              {previewAsset && (
                <>
                  {formatSize(previewAsset.size)} •{" "}
                  {format(previewAsset.createdAt, "yyyy/M/d HH:mm")}
                </>
              )}
            </div>
            {previewAsset && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleOpenFile(previewAsset.path)}
                  className="h-8 text-xs"
                >
                  <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                  打开
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleExport(previewAsset)}
                  className="h-8 text-xs"
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  导出
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
