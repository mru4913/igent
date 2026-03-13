import React, { useState, useEffect } from 'react';
import { useAssetStore } from '../../stores/assetStore';
import { AssetType } from '../../types/asset';
import { FileText, Image, Video, Music, Grid, File } from 'lucide-react';
import { cn } from '../../lib/utils';
import { ScrollArea } from '../ui/scroll-area';

interface CategoryItem {
  id: 'all' | AssetType;
  label: string;
  icon: React.ReactNode;
}

const categories: CategoryItem[] = [
  { id: 'all', label: '全部', icon: <Grid className="w-4 h-4" /> },
  { id: 'document', label: '文档', icon: <FileText className="w-4 h-4" /> },
  { id: 'image', label: '图片', icon: <Image className="w-4 h-4" /> },
  { id: 'video', label: '视频', icon: <Video className="w-4 h-4" /> },
  { id: 'audio', label: '音频', icon: <Music className="w-4 h-4" /> },
  { id: 'other', label: '其他', icon: <File className="w-4 h-4" /> },
];

export function AssetSidebar() {
  const { assets, selectedType, setSelectedType } = useAssetStore();
  const [width, setWidth] = useState(160);
  const [isResizing, setIsResizing] = useState(false);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      const newWidth = e.clientX - 52; // Subtract main sidebar width
      if (newWidth >= 160 && newWidth <= 400) {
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

  const getCount = (type: 'all' | AssetType) => {
    if (type === 'all') return assets.length;
    return assets.filter((a) => a.type === type).length;
  };

  return (
    <div
      style={{ width }}
      className="group/sidebar relative flex shrink-0 flex-col border-r bg-background h-full"
    >
      <div className="p-4 pb-2 space-y-4">
        <h2 className="font-bold text-lg text-foreground px-2">资产</h2>
      </div>

      <ScrollArea className="flex-1 w-full">
        <div className="flex flex-col gap-0.5 pb-2 px-2">
          {categories.map((category) => (
            <button
              key={category.id}
              onClick={() => setSelectedType(category.id)}
              className={cn(
                "flex items-center justify-between w-full px-3 py-2 text-[13px] text-left transition-all duration-200 ease-in-out rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selectedType === category.id
                  ? "bg-black/5 dark:bg-white/10 text-primary font-medium"
                  : "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 hover:text-foreground"
              )}
            >
              <div className="flex items-center gap-2 truncate">
                {category.icon}
                <span className="truncate">{category.label}</span>
              </div>
              <span className="text-xs opacity-70 ml-2">{getCount(category.id)}</span>
            </button>
          ))}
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
    </div>
  );
}
