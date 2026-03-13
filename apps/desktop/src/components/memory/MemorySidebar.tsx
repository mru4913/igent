import { useState, useEffect, useMemo, useRef } from "react"
import {
  ChevronRight,
  ChevronDown,
  FileText,
  Folder,
  FolderOpen,
  MoreHorizontal,
  Trash,
  Pencil,
  FilePlus,
  FolderPlus,
  Search,
  ChevronsLeft,
  ArrowDownAZ,
  Download,
  Star,
  GripVertical,
  Calendar,
  ArrowUpNarrowWide,
  ArrowDownWideNarrow,
  FolderOpen as FolderOpenIcon
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { useToast } from "@/components/ui/use-toast"
import { useMemoryStore } from "@/stores/memoryStore"
import { useSettingsStore } from "@/stores/settingsStore"
import { FileNode } from "@/services/fs"
import { join, dirname, basename } from '@tauri-apps/api/path'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

interface FileTreeItemProps {
  node: FileNode
  level?: number
  selectedFile: string | null
  onSelect: (path: string) => void
  onDelete: (path: string) => void
  onRename: (path: string) => void
  onCreate: (parentPath: string, type: 'file' | 'folder') => void
  onMove: (sourcePath: string, targetPath: string) => void
  onReveal: (path: string) => void
  collapseSignal: number
  forceExpand?: boolean
}

function FileTreeItem({
  node,
  level = 0,
  selectedFile,
  onSelect,
  onDelete,
  onRename,
  onCreate,
  onMove,
  onReveal,
  collapseSignal,
  forceExpand = false
}: FileTreeItemProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)
  const { memoryIndex } = useMemoryStore()

  // Metadata for this file
  const metadata = memoryIndex[node.path] || {}

  useEffect(() => {
    if (collapseSignal > 0) {
      setIsOpen(false)
    }
  }, [collapseSignal])

  useEffect(() => {
    if (forceExpand) {
      setIsOpen(true)
    }
  }, [forceExpand])

  const handleCreate = (type: 'file' | 'folder') => {
    onCreate(node.path, type)
    setIsOpen(true)
  }

  const handleRename = () => {
    onRename(node.path)
  }

  const handleDelete = () => {
    onDelete(node.path)
  }

  // Drag & Drop Handlers
  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData('text/plain', node.path)
    e.dataTransfer.effectAllowed = 'move'
    // Set drag image or styling
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (node.type === 'folder' && !node.path.includes(e.dataTransfer.getData('text/plain'))) {
      setIsDragOver(true)
      e.dataTransfer.dropEffect = 'move'
    }
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
    const sourcePath = e.dataTransfer.getData('text/plain')
    if (sourcePath && sourcePath !== node.path) {
      onMove(sourcePath, node.path)
    }
  }

  const isSelected = selectedFile === node.path

  if (node.type === "folder") {
    return (
      <div className="select-none text-sm">
        <div
          className={cn(
            "group flex items-center gap-1.5 py-1 px-2 rounded-r-md cursor-pointer transition-all duration-200 ease-in-out mb-0.5 border-l-2 border-transparent",
            "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 hover:text-foreground",
            isSelected && "bg-black/5 dark:bg-white/10 text-primary font-medium border-primary",
            isDragOver && "bg-blue-100 dark:bg-blue-900/30 border-blue-500"
          )}
          style={{ paddingLeft: `${level * 12 + 8}px` }}
          onClick={(e) => {
            e.stopPropagation()
            setIsOpen(!isOpen)
          }}
          draggable
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <span className="opacity-70 group-hover:opacity-100 transition-opacity">
            {isOpen ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </span>

          <span className={cn("transition-colors", isSelected ? "text-blue-500" : "text-muted-foreground/70 group-hover:text-blue-400/80")}>
            {isOpen ? <FolderOpen className="h-3.5 w-3.5" /> : <Folder className="h-3.5 w-3.5" />}
          </span>

          <span className="flex-1 truncate">
            {node.name}
          </span>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={cn(
                  "h-5 w-5 opacity-0 group-hover:opacity-100 transition-opacity ml-1 rounded-full hover:bg-black/5 dark:hover:bg-white/5",
                  isOpen && "opacity-100"
                )}
                onClick={(e) => e.stopPropagation()}
              >
                <MoreHorizontal className="h-3 w-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-40">
              <DropdownMenuItem onClick={() => handleCreate('file')}>
                <FilePlus className="mr-2 h-4 w-4" /> 新建文件
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleCreate('folder')}>
                <FolderPlus className="mr-2 h-4 w-4" /> 新建文件夹
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onReveal(node.path)}>
                <FolderOpenIcon className="mr-2 h-4 w-4" /> 在访达中显示
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleRename}>
                <Pencil className="mr-2 h-4 w-4" /> 重命名
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleDelete} className="text-destructive focus:text-destructive">
                <Trash className="mr-2 h-4 w-4" /> 删除
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {isOpen && node.children && (
          <div>
            {node.children.map((child) => (
              <FileTreeItem
                key={child.id}
                node={child}
                level={level + 1}
                selectedFile={selectedFile}
                onSelect={onSelect}
                onDelete={onDelete}
                onRename={onRename}
                onCreate={onCreate}
                onMove={onMove}
                onReveal={onReveal}
                collapseSignal={collapseSignal}
                forceExpand={forceExpand}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className={cn(
        "group flex items-center gap-2 py-1.5 px-2 rounded-xl text-[13px] cursor-pointer transition-all duration-200 ease-in-out mb-0.5",
        isSelected
          ? "bg-black/5 dark:bg-white/10 text-primary font-medium"
          : "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 hover:text-foreground"
      )}
      style={{ paddingLeft: `${level * 12 + 20}px` }}
      onClick={() => onSelect(node.path)}
      draggable
      onDragStart={handleDragStart}
    >
      <FileText className={cn("h-3.5 w-3.5 shrink-0 transition-colors", isSelected ? "text-primary" : "text-muted-foreground/60 group-hover:text-primary/70")} />

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate">{node.name.replace(/\.md$/, '')}</span>
          {metadata.status && (
            <Badge variant="outline" className="text-[9px] h-3.5 px-1 py-0 border-muted-foreground/30 text-muted-foreground font-normal">
              {metadata.status}
            </Badge>
          )}
        </div>
        {metadata.tags && metadata.tags.length > 0 && (
          <div className="flex gap-1 mt-0.5">
            {metadata.tags.slice(0, 2).map((tag: string) => (
              <span key={tag} className="text-[9px] text-muted-foreground/50">#{tag}</span>
            ))}
            {metadata.tags.length > 2 && <span className="text-[9px] text-muted-foreground/50">...</span>}
          </div>
        )}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              "h-5 w-5 opacity-0 group-hover:opacity-100 transition-opacity ml-1 rounded-full hover:bg-black/5 dark:hover:bg-white/5",
              isSelected && "opacity-100"
            )}
            onClick={(e) => e.stopPropagation()}
          >
            <MoreHorizontal className="h-3 w-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-40">
          <DropdownMenuItem onClick={() => onReveal(node.path)}>
            <FolderOpenIcon className="mr-2 h-4 w-4" /> 在访达中显示
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handleRename}>
            <Pencil className="mr-2 h-4 w-4" /> 重命名
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleDelete} className="text-destructive focus:text-destructive">
            <Trash className="mr-2 h-4 w-4" /> 删除
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

const filterTree = (nodes: FileNode[], query: string): FileNode[] => {
  if (!nodes || !Array.isArray(nodes)) return []
  if (!query) return nodes

  return nodes.reduce((acc: FileNode[], node) => {
    if (!node) return acc;

    // Safety check for node properties
    const nodeName = node.name || '';
    const nodeType = node.type || 'file';

    if (nodeType === 'file') {
      if (nodeName.toLowerCase().includes(query.toLowerCase())) {
        acc.push(node)
      }
    } else if (nodeType === 'folder') {
      // Ensure children is an array
      const children = Array.isArray(node.children) ? node.children : [];
      const filteredChildren = filterTree(children, query)

      if (filteredChildren.length > 0 || nodeName.toLowerCase().includes(query.toLowerCase())) {
        acc.push({ ...node, children: filteredChildren })
      }
    }
    return acc
  }, [])
}

export default function MemorySidebar() {
  const {
    fileTree,
    loadTree,
    selectedFile,
    selectFile,
    deleteItem,
    renameItem,
    createItem,
    revealItem,
    sortOrder,
    setSortOrder
  } = useMemoryStore()
  const { memory: { memoriesPath } } = useSettingsStore()
  const [searchQuery, setSearchQuery] = useState("")
  const [isSearchVisible, setIsSearchVisible] = useState(false)
  const [collapseSignal, setCollapseSignal] = useState(0)
  const [width, setWidth] = useState(160)
  const [isResizing, setIsResizing] = useState(false)
  const { toast } = useToast()

  // Create Dialog State
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [createType, setCreateType] = useState<'file' | 'folder'>('file')
  const [createParentPath, setCreateParentPath] = useState<string | null>(null)
  const [newItemName, setNewItemName] = useState("")

  const [isRenameDialogOpen, setIsRenameDialogOpen] = useState(false)
  const [itemToRename, setItemToRename] = useState<{ path: string, name: string } | null>(null)
  const [renameValue, setRenameValue] = useState("")

  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
  const [itemToDelete, setItemToDelete] = useState<{ path: string, name: string } | null>(null)

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      const newWidth = e.clientX - 52; // Subtract main sidebar width
      if (newWidth >= 160 && newWidth <= 500) {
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

  useEffect(() => {
    if (memoriesPath) {
      loadTree()
    }
  }, [loadTree, memoriesPath])

  const handleCreateAtRoot = (type: 'file' | 'folder') => {
    if (!memoriesPath) {
      toast({
        variant: "destructive",
        title: "未配置记忆路径",
        description: "请先在设置中配置记忆路径。",
      })
      return
    }
    setCreateType(type)
    setCreateParentPath(memoriesPath)
    setNewItemName("")
    setIsCreateDialogOpen(true)
  }

  const handleCreate = (parentPath: string, type: 'file' | 'folder') => {
    setCreateType(type)
    setCreateParentPath(parentPath)
    setNewItemName("")
    setIsCreateDialogOpen(true)
  }

  const handleConfirmCreate = async () => {
    console.log('[MemorySidebar] handleConfirmCreate initiated', { newItemName, createParentPath, createType });

    if (!newItemName.trim() || !createParentPath) {
      console.warn('[MemorySidebar] Creation aborted: missing name or parent path');
      return
    }

    try {
      console.log('[MemorySidebar] Constructing path...');

      let finalName = newItemName.trim()
      if (createType === 'file' && !finalName.endsWith('.md')) {
        finalName += '.md'
      }
      console.log('[MemorySidebar] Final name determined:', finalName);

      const path = await join(createParentPath, finalName)
      console.log('[MemorySidebar] Full path constructed:', path);

      console.log('[MemorySidebar] Calling createItem...');
      await createItem(path, createType)
      console.log('[MemorySidebar] createItem successful');

      setIsCreateDialogOpen(false)
      setNewItemName("")
      toast({
        title: "创建成功",
        description: `已创建 ${createType === 'file' ? '文件' : '文件夹'} "${finalName}"`,
      })
    } catch (error) {
      console.error("[MemorySidebar] Failed to create item - Full Error:", error)
      if (error instanceof Error) {
        console.error("[MemorySidebar] Error stack:", error.stack);
      }
      toast({
        variant: "destructive",
        title: "创建失败",
        description: error instanceof Error ? error.message : "未知错误",
      })
    }
  }

  const handleRenameClick = (path: string) => {
    const name = path.split(/[\\/]/).pop() || ""
    setItemToRename({ path, name })
    setRenameValue(name)
    setIsRenameDialogOpen(true)
  }

  const handleConfirmRename = async () => {
    if (!itemToRename || !renameValue.trim() || renameValue === itemToRename.name) {
      setIsRenameDialogOpen(false)
      return
    }

    try {
      const parent = await dirname(itemToRename.path)
      const newPath = await join(parent, renameValue)
      await renameItem(itemToRename.path, newPath)
      toast({
        title: "重命名成功",
        description: `已将 "${itemToRename.name}" 重命名为 "${renameValue}"`
      })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "重命名失败",
        description: error instanceof Error ? error.message : "未知错误",
      })
    } finally {
      setIsRenameDialogOpen(false)
      setItemToRename(null)
    }
  }

  const handleDeleteClick = (path: string) => {
    const name = path.split(/[\\/]/).pop() || ""
    setItemToDelete({ path, name })
    setIsDeleteDialogOpen(true)
  }

  const handleConfirmDelete = async () => {
    if (!itemToDelete) return

    try {
      await deleteItem(itemToDelete.path)
      toast({
        title: "删除成功",
        description: `已删除 "${itemToDelete.name}"`
      })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "删除失败",
        description: error instanceof Error ? error.message : "未知错误",
      })
    } finally {
      setIsDeleteDialogOpen(false)
      setItemToDelete(null)
    }
  }

  const handleMove = async (sourcePath: string, targetFolder: string) => {
    const fileName = await basename(sourcePath);
    const newPath = await join(targetFolder, fileName);

    if (sourcePath === newPath) return; // Dropped in same folder

    await renameItem(sourcePath, newPath);
  }

  const toggleSort = () => {
    if (sortOrder === 'name') setSortOrder('date-desc');
    else if (sortOrder === 'date-desc') setSortOrder('date');
    else setSortOrder('name');
  }

  const SortIcon = useMemo(() => {
    if (sortOrder === 'name') return ArrowDownAZ;
    if (sortOrder === 'date-desc') return ArrowDownWideNarrow;
    return ArrowUpNarrowWide;
  }, [sortOrder]);

  const filteredTree = useMemo(() => filterTree(fileTree, searchQuery), [fileTree, searchQuery])

  return (
    <div
      style={{ width }}
      className="group/sidebar relative flex shrink-0 flex-col border-r bg-background h-full"
    >
      {/* Header */}
      <div className="p-4 pb-2 space-y-4">
        <h2 className="font-bold text-lg text-foreground px-2">
          记忆
        </h2>

        {/* Action Bar */}
        <div className="flex items-center justify-center gap-1 px-1">
          <TooltipProvider delayDuration={300}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7 rounded-full hover:bg-black/5 dark:hover:bg-white/5" onClick={() => handleCreateAtRoot('file')}>
                  <FilePlus className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>新建文件</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7 rounded-full hover:bg-black/5 dark:hover:bg-white/5" onClick={() => handleCreateAtRoot('folder')}>
                  <FolderPlus className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>新建文件夹</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={isSearchVisible ? "secondary" : "ghost"}
                  size="icon"
                  className="h-7 w-7 rounded-full hover:bg-black/5 dark:hover:bg-white/5"
                  onClick={() => {
                    setIsSearchVisible(!isSearchVisible)
                    if (isSearchVisible) setSearchQuery("")
                  }}
                >
                  <Search className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>搜索</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>

        {/* Search Input */}
        {isSearchVisible && (
          <div className="relative px-1 animate-in fade-in slide-in-from-top-2 duration-200">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="搜索文件..."
              className="h-8 pl-8 text-xs bg-background rounded-full"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              autoFocus
            />
          </div>
        )}
      </div>

      {/* File Tree */}
      <ScrollArea className="flex-1">
        <div className="pb-4 pt-2 px-2">
          {filteredTree.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-xs">
              {searchQuery ? "无匹配文件" : "暂无文件"}
            </div>
          ) : (
            filteredTree.map((node) => (
              <FileTreeItem
                key={node.id}
                node={node}
                selectedFile={selectedFile}
                onSelect={selectFile}
                onDelete={handleDeleteClick}
                onRename={handleRenameClick}
                onCreate={handleCreate}
                onMove={handleMove}
                onReveal={revealItem}
                collapseSignal={collapseSignal}
                forceExpand={!!searchQuery}
              />
            ))
          )}
        </div>
      </ScrollArea>

      {/* Resize Handle */}
      <div
        className="absolute right-[-2px] top-0 h-full w-[4px] cursor-col-resize hover:bg-primary/20 active:bg-primary/40 transition-colors z-50"
        onMouseDown={(e) => {
          e.preventDefault();
          setIsResizing(true);
        }}
      />

      {/* Create Dialog */}
      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建{createType === 'file' ? '文件' : '文件夹'}</DialogTitle>
            <DialogDescription>
              请输入新{createType === 'file' ? '文件' : '文件夹'}的名称。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="name" className="text-right">
                名称
              </Label>
              <Input
                id="name"
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                className="col-span-3"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleConfirmCreate()
                  }
                }}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsCreateDialogOpen(false)}>
              取消
            </Button>
            <Button onClick={handleConfirmCreate}>创建</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename Dialog */}
      <Dialog open={isRenameDialogOpen} onOpenChange={setIsRenameDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>重命名</DialogTitle>
            <DialogDescription>
              请输入 "{itemToRename?.name}" 的新名称。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="rename-name" className="text-right">
                名称
              </Label>
              <Input
                id="rename-name"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="col-span-3"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleConfirmRename()
                  }
                }}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsRenameDialogOpen(false)}>
              取消
            </Button>
            <Button onClick={handleConfirmRename}>重命名</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Alert Dialog */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确定要删除吗？</AlertDialogTitle>
            <AlertDialogDescription>
              您正在删除 "{itemToDelete?.name}"。此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
