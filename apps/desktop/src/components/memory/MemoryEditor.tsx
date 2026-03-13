import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from 'tiptap-markdown'
import Placeholder from '@tiptap/extension-placeholder'
import Underline from '@tiptap/extension-underline'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import { TableCell } from '@tiptap/extension-table-cell'
import { TableHeader } from '@tiptap/extension-table-header'
import Link from '@tiptap/extension-link'
import { useEffect, useState, useRef, useMemo } from 'react'
import { useMemoryStore } from '@/stores/memoryStore'
import { File, Star, ChevronRight, Eye, Columns2, Code, PanelTopOpen, PanelTopClose, Save } from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { MemoryEditorToolbar } from './MemoryEditorToolbar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { useSettingsStore } from '@/stores/settingsStore'
import { MemoryMetadata } from '@/services/fs'

export default function MemoryEditor() {
  const { selectedFile, selectedFileContent, saveFile, isSaving, isLoading, memoryIndex } = useMemoryStore()
  const { memory: { memoriesPath } } = useSettingsStore()
  const [viewMode, setViewMode] = useState<'wysiwyg' | 'source'>('wysiwyg')
  const [showMetadata, setShowMetadata] = useState(false)
  const [localContent, setLocalContent] = useState('')
  const scrollAreaRef = useRef<HTMLDivElement>(null)

  // Scroll sync mechanism
  const switchMode = (newMode: 'wysiwyg' | 'source') => {
    if (newMode === viewMode) return

    // Capture current scroll ratio
    let ratio = 0
    const viewport = scrollAreaRef.current?.querySelector('[data-radix-scroll-area-viewport]') as HTMLElement
    if (viewport) {
      const maxScroll = viewport.scrollHeight - viewport.clientHeight
      if (maxScroll > 0) {
        ratio = viewport.scrollTop / maxScroll
      }
    }

    setViewMode(newMode)

    // Restore scroll after render
    // Use requestAnimationFrame to ensure DOM has updated
    requestAnimationFrame(() => {
      const newViewport = scrollAreaRef.current?.querySelector('[data-radix-scroll-area-viewport]') as HTMLElement
      if (newViewport) {
        const newMaxScroll = newViewport.scrollHeight - newViewport.clientHeight
        if (newMaxScroll > 0) {
          newViewport.scrollTop = ratio * newMaxScroll
        }
      }
    })
  }


  // Metadata state
  const metadata = selectedFile ? (memoryIndex[selectedFile] || {}) : {}

  const handleMetadataChange = (key: keyof MemoryMetadata, value: any) => {
    saveFile({ metadata: { [key]: value } })
  }

  const extensions = useMemo(() => [
    StarterKit.configure({
      link: false,
    }),
    Markdown.configure({}),
    Placeholder.configure({
      placeholder: '开始输入...',
    }),
    Underline.configure({}),
    TaskList.configure({}),
    TaskItem.configure({
      nested: true,
    }),
    Table.configure({
      resizable: true,
    }),
    TableRow.configure({}),
    TableHeader.configure({}),
    TableCell.configure({}),
    Link.configure({
      openOnClick: false,
      linkOnPaste: true,
    }),
  ], [])

  const editor = useEditor({
    extensions,
    content: selectedFileContent,
    editorProps: {
      attributes: {
        class: 'prose prose-sm dark:prose-invert max-w-none focus:outline-none min-h-[500px] py-4 px-1',
      },
    },
    onUpdate: ({ editor }) => {
      if (!editor || !editor.storage) return
      // Safe access to markdown storage
      const storage = editor.storage as any
      if (!storage || !storage.markdown) return

      const content = storage.markdown.getMarkdown()
      saveFile({ content })
      setLocalContent(content)
    },
  })

  // Sync content when selection changes
  useEffect(() => {
    if (selectedFile) {
      setLocalContent(selectedFileContent)

      if (!editor || !editor.storage) return

      // Safe access to markdown storage
      const storage = editor.storage as any
      if (!storage || !storage.markdown) return

      const markdownStorage = storage.markdown

      // Check if getMarkdown exists before calling it
      if (markdownStorage && typeof markdownStorage.getMarkdown === 'function' && selectedFileContent !== markdownStorage.getMarkdown()) {
        editor.commands.setContent(selectedFileContent)
      }
    }
  }, [selectedFile, selectedFileContent, editor])

  if (!selectedFile) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground bg-muted/10">
        <div className="text-center">
          <File className="h-12 w-12 mx-auto mb-4 opacity-20" />
          <p>选择文件以编辑</p>
        </div>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground">
        加载中...
      </div>
    )
  }

  const fileName = selectedFile.split(/[\\/]/).pop()

  // Calculate breadcrumbs
  const getBreadcrumbs = () => {
    if (!selectedFile || !memoriesPath) return [fileName || '']

    // Normalize paths to handle different OS separators
    const normalize = (path: string) => path.replace(/\\/g, '/')
    const normalizedSelected = normalize(selectedFile)
    const normalizedRoot = normalize(memoriesPath)

    if (normalizedSelected.startsWith(normalizedRoot)) {
      const relative = normalizedSelected.slice(normalizedRoot.length)
      return relative.split('/').filter(Boolean)
    }

    return [fileName || '']
  }

  const breadcrumbs = getBreadcrumbs()
  const charCount = localContent.length

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-background">
      {/* Editor Header - Breadcrumb & Actions */}
      <div className="border-b h-10 px-4 flex items-center justify-between bg-background shrink-0">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground overflow-hidden">
          {breadcrumbs.map((segment, index) => {
            const isLast = index === breadcrumbs.length - 1;
            return (
              <div key={index} className="flex items-center gap-1.5">
                <span className={cn(
                  "truncate max-w-[200px]",
                  isLast ? "font-medium text-foreground" : "hover:text-foreground transition-colors cursor-default"
                )}>
                  {segment}
                </span>
                {!isLast && <ChevronRight className="h-3 w-3 text-muted-foreground/40" />}
                {isLast && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-4 w-4 ml-1 opacity-50 hover:opacity-100"
                    onClick={() => setShowMetadata(!showMetadata)}
                  >
                    {showMetadata ? <PanelTopClose className="h-3 w-3" /> : <PanelTopOpen className="h-3 w-3" />}
                  </Button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <span className={cn("text-[10px] transition-colors mr-2 uppercase tracking-wider font-medium", isSaving ? "text-yellow-500" : "text-muted-foreground/40")}>
            {isSaving ? "保存中..." : "已保存"}
          </span>
          <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-yellow-500">
            <Star className={cn("h-3.5 w-3.5", metadata.importance && metadata.importance > 0 && "fill-yellow-500 text-yellow-500")} />
          </Button>
        </div>
      </div>

      {/* Metadata Panel */}
      {showMetadata && (
        <div className="bg-muted/10 border-b p-4 animate-in slide-in-from-top-2 duration-200">
          <div className="grid grid-cols-2 gap-4 max-w-2xl">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">标签 (逗号分隔)</Label>
              <Input
                className="h-8 text-sm"
                placeholder="例如: 工作, 想法"
                value={metadata.tags?.join(', ') || ''}
                onChange={(e) => handleMetadataChange('tags', e.target.value.split(',').map(t => t.trim()).filter(Boolean))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">状态</Label>
              <div className="flex gap-2 mt-1">
                {['active', 'draft', 'archived'].map(status => (
                  <Badge
                    key={status}
                    variant={metadata.status === status ? 'default' : 'outline'}
                    className="cursor-pointer"
                    onClick={() => handleMetadataChange('status', status)}
                  >
                    {status}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toolbar (Only in WYSIWYG) */}
      {viewMode === 'wysiwyg' && <MemoryEditorToolbar editor={editor} />}

      {/* Editor Content */}
      <ScrollArea className="flex-1" ref={scrollAreaRef}>
        {viewMode === 'wysiwyg' ? (
          <div className="max-w-4xl mx-auto px-12 py-8">
            <EditorContent editor={editor} />
          </div>
        ) : (
          <div className="h-full bg-slate-950/30">
            <textarea
              className="w-full h-full min-h-[80vh] p-8 font-mono text-sm bg-transparent resize-none focus:outline-none leading-relaxed"
              value={localContent}
              spellCheck={false}
              onChange={(e) => {
                setLocalContent(e.target.value)
                saveFile({ content: e.target.value })
              }}
            />
          </div>
        )}
      </ScrollArea>

      {/* Status Footer */}
      <div className="border-t h-8 px-3 flex items-center justify-between text-[10px] text-muted-foreground bg-muted/20 shrink-0 select-none">
        <div className="flex items-center gap-4">
          <span className="opacity-70">字符数: {charCount}</span>
          <span className="opacity-70">模式: {viewMode === 'wysiwyg' ? '可视化' : '源码'}</span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant={viewMode === 'wysiwyg' ? 'secondary' : 'ghost'}
            size="icon"
            className="h-6 w-6"
            onClick={() => switchMode('wysiwyg')}
          >
            <Eye className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant={viewMode === 'source' ? 'secondary' : 'ghost'}
            size="icon"
            className="h-6 w-6"
            onClick={() => switchMode('source')}
          >
            <Code className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  )
}
