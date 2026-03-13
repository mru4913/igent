import React, { useState, useMemo } from 'react';
import { useAssetStore } from '../../stores/assetStore';
import { getAssetUrl, openAsset, revealAsset } from '../../services/assetService';
import { Asset } from '../../types/asset';
import { Search, Upload, Trash2, FolderOpen, FileText, Film, Music, MoreVertical, Grid as GridIcon, List as ListIcon, Edit2, Plus, Download, Eye, X, ExternalLink } from 'lucide-react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { copyFile } from '@tauri-apps/plugin-fs';
import { format } from 'date-fns';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { cn } from '../../lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '../ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose } from '../ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";

export function AssetList() {
  const { assets, searchQuery, selectedType, setSearchQuery, importFiles, deleteAsset, renameAsset } = useAssetStore();
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
  const [previewAsset, setPreviewAsset] = useState<Asset | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState<Asset | null>(null);
  const [newName, setNewName] = useState('');

  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {
      const matchesType = selectedType === 'all' || asset.type === selectedType;
      const matchesSearch = asset.name.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesType && matchesSearch;
    });
  }, [assets, selectedType, searchQuery]);

  const handleImport = async () => {
    try {
      const selected = await open({
        multiple: true,
        directory: false,
      });

      if (selected) {
        const paths = Array.isArray(selected) ? selected : [selected];
        await importFiles(paths);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleOpenFile = async (path: string) => {
    try {
      await openAsset(path);
    } catch (error) {
      console.error("Failed to open file", error);
    }
  };

  const handleRevealInFinder = async (path: string) => {
    try {
      await revealAsset(path);
    } catch (error) {
      console.error("Failed to reveal file", error);
    }
  };

  const handleExport = async (asset: Asset) => {
    try {
      const selected = await save({
        defaultPath: asset.name,
      });

      if (selected) {
        await copyFile(asset.path, selected);
      }
    } catch (error) {
      console.error("Failed to export file", error);
    }
  };

  const handleDelete = async () => {
    if (deleteConfirmation) {
      await deleteAsset(deleteConfirmation.id);
      setDeleteConfirmation(null);
    }
  };

  const handleRename = async () => {
    if (editingAsset && newName.trim()) {
      await renameAsset(editingAsset.id, newName.trim());
      setEditingAsset(null);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const renderIcon = (asset: Asset) => {
    if (asset.type === 'image') {
      return (
        <div className="w-full h-full bg-secondary/50 flex items-center justify-center overflow-hidden">
           <img
            src={getAssetUrl(asset.path)}
            alt={asset.name}
            className="w-full h-full object-cover transition-transform hover:scale-105"
            loading="lazy"
          />
        </div>
      );
    }

    const Icon = asset.type === 'video' ? Film :
                 asset.type === 'audio' ? Music :
                 FileText;

    return (
      <div className="w-full h-full bg-secondary/30 flex items-center justify-center text-muted-foreground/50">
        <Icon className="w-8 h-8" />
      </div>
    );
  };

  const renderPreviewContent = (asset: Asset) => {
    const url = getAssetUrl(asset.path);
    if (asset.type === 'image') {
      return <img src={url} alt={asset.name} className="max-w-full max-h-[70vh] object-contain rounded-md" />;
    }
    if (asset.type === 'video') {
      return <video src={url} controls className="max-w-full max-h-[70vh] rounded-md" />;
    }
    if (asset.type === 'audio') {
      return (
        <div className="flex flex-col items-center gap-4 p-8">
            <Music className="w-24 h-24 text-muted-foreground/50" />
            <audio src={url} controls className="w-full min-w-[300px]" />
        </div>
      );
    }
    return (
        <div className="flex flex-col items-center gap-4 p-12 text-muted-foreground">
            <FileText className="w-24 h-24 opacity-50" />
            <p>无法预览此文件类型</p>
            <Button onClick={() => handleOpenFile(asset.path)}>打开文件</Button>
        </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-background">
      {/* Header */}
      <header className="h-10 border-b flex items-center px-4 justify-between bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-10 shrink-0 gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="搜索资产..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8 h-8 text-xs bg-muted/50 border-none focus-visible:ring-1"
          />
        </div>

        <div className="flex items-center gap-2">
           <div className="flex items-center bg-muted/50 rounded-lg p-0.5">
            <Button
              variant="ghost"
              size="icon"
              className={cn("h-6 w-6 rounded-md", viewMode === 'grid' && "bg-background shadow-sm")}
              onClick={() => setViewMode('grid')}
            >
              <GridIcon className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={cn("h-6 w-6 rounded-md", viewMode === 'list' && "bg-background shadow-sm")}
              onClick={() => setViewMode('list')}
            >
              <ListIcon className="h-3.5 w-3.5" />
            </Button>
          </div>

          <Button size="sm" onClick={handleImport} className="h-8 gap-1.5 px-3 rounded-full text-xs font-medium transition-all duration-200 ease-in-out">
            <Upload className="h-3.5 w-3.5" />
            导入
          </Button>
        </div>
      </header>

      {/* Content */}
      <div className="flex-1 overflow-auto p-4">
        {filteredAssets.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-muted-foreground">
            <div className="bg-muted/30 p-4 rounded-full mb-4">
              <FolderOpen className="h-8 w-8 opacity-50" />
            </div>
            <p className="text-sm font-medium">未找到资产</p>
            <p className="text-xs text-muted-foreground mt-1 mb-4">拖拽文件到这里或点击导入</p>
            <Button variant="outline" size="sm" onClick={handleImport} className="gap-2 h-8 rounded-full transition-all duration-200 ease-in-out">
              <Plus className="h-3.5 w-3.5" />
              导入文件
            </Button>
          </div>
        ) : (
          <>
            {viewMode === 'grid' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {filteredAssets.map((asset) => (
                  <div
                    key={asset.id}
                    className="group relative border rounded-xl overflow-hidden bg-card hover:shadow-md transition-all duration-200 ease-in-out hover:border-primary/20 cursor-pointer"
                    onDoubleClick={() => handleOpenFile(asset.path)}
                  >
                    <div className="aspect-square bg-muted/10">
                      {renderIcon(asset)}
                    </div>
                    <div className="p-2.5 border-t bg-card/50 backdrop-blur-sm">
                      <div className="flex items-center justify-between gap-2">
                        <div className="truncate text-[13px] font-medium leading-none" title={asset.name}>{asset.name}</div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-all duration-200 ease-in-out -mr-1 hover:bg-muted">
                              <MoreVertical className="h-3.5 w-3.5 text-muted-foreground" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            <DropdownMenuItem onClick={() => handleOpenFile(asset.path)}>
                              <ExternalLink className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
                              <span className="text-[13px]">打开</span>
                            </DropdownMenuItem>
                             <DropdownMenuItem onClick={() => setPreviewAsset(asset)}>
                              <Eye className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
                              <span className="text-[13px]">预览</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleRevealInFinder(asset.path)}>
                              <FolderOpen className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
                              <span className="text-[13px]">在访达中显示</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleExport(asset)}>
                              <Download className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
                              <span className="text-[13px]">导出</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => {
                              setEditingAsset(asset);
                              setNewName(asset.name);
                            }}>
                              <Edit2 className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
                              <span className="text-[13px]">重命名</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteConfirmation(asset)}>
                              <Trash2 className="h-3.5 w-3.5 mr-2" />
                              <span className="text-[13px]">删除</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      <div className="flex justify-between items-center text-[10px] text-muted-foreground mt-1.5 font-medium">
                        <span className="bg-muted/50 px-1.5 py-0.5 rounded">{formatSize(asset.size)}</span>
                        <span>{format(asset.createdAt, 'MMM d')}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="border rounded-xl overflow-hidden bg-card">
                <table className="w-full text-sm text-left">
                  <thead className="bg-muted/30 text-muted-foreground font-medium border-b text-xs">
                    <tr>
                      <th className="px-4 py-2.5 font-medium w-[40%]">名称</th>
                      <th className="px-4 py-2.5 font-medium w-[15%]">类型</th>
                      <th className="px-4 py-2.5 font-medium w-[15%]">大小</th>
                      <th className="px-4 py-2.5 font-medium w-[20%]">添加日期</th>
                      <th className="px-4 py-2.5 w-[10%]"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredAssets.map((asset) => (
                      <tr
                        key={asset.id}
                        className="hover:bg-muted/30 group transition-colors cursor-pointer"
                        onDoubleClick={() => handleOpenFile(asset.path)}
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-3 max-w-[300px]">
                            <div className="h-8 w-8 rounded-md bg-muted/50 flex items-center justify-center shrink-0 overflow-hidden">
                              {asset.type === 'image' ? (
                                <img src={getAssetUrl(asset.path)} alt="" className="h-full w-full object-cover" />
                              ) : asset.type === 'video' ? (
                                <Film className="h-4 w-4 text-purple-500" />
                              ) : asset.type === 'audio' ? (
                                <Music className="h-4 w-4 text-green-500" />
                              ) : (
                                <FileText className="h-4 w-4 text-orange-500" />
                              )}
                            </div>
                            <span className="truncate text-[13px] font-medium" title={asset.name}>{asset.name}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 capitalize text-[13px] text-muted-foreground">{asset.type}</td>
                        <td className="px-4 py-2.5 text-[13px] text-muted-foreground font-mono">{formatSize(asset.size)}</td>
                        <td className="px-4 py-2.5 text-[13px] text-muted-foreground">{format(asset.createdAt, 'MMM d, yyyy')}</td>
                        <td className="px-4 py-2.5 text-right">
                           <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-all duration-200 ease-in-out">
                                <MoreVertical className="h-3.5 w-3.5 text-muted-foreground" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-40">
                              <DropdownMenuItem onClick={() => handleOpenFile(asset.path)}>
                                <ExternalLink className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
                                <span className="text-[13px]">打开</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setPreviewAsset(asset)}>
                                <Eye className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
                                <span className="text-[13px]">预览</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleRevealInFinder(asset.path)}>
                                <FolderOpen className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
                                <span className="text-[13px]">在访达中显示</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleExport(asset)}>
                                <Download className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
                                <span className="text-[13px]">导出</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => {
                                setEditingAsset(asset);
                                setNewName(asset.name);
                              }}>
                                <Edit2 className="h-3.5 w-3.5 mr-2 text-muted-foreground" />
                                <span className="text-[13px]">重命名</span>
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteConfirmation(asset)}>
                                <Trash2 className="h-3.5 w-3.5 mr-2" />
                                <span className="text-[13px]">删除</span>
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
      <Dialog open={!!editingAsset} onOpenChange={(open) => !open && setEditingAsset(null)}>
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
                if (e.key === 'Enter') handleRename();
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingAsset(null)}>取消</Button>
            <Button onClick={handleRename}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!deleteConfirmation} onOpenChange={(open) => !open && setDeleteConfirmation(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除？</AlertDialogTitle>
            <AlertDialogDescription>
              此操作将永久删除 "{deleteConfirmation?.name}"。此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Preview Dialog */}
      <Dialog open={!!previewAsset} onOpenChange={(open) => !open && setPreviewAsset(null)}>
        <DialogContent className="sm:max-w-4xl max-h-[90vh] flex flex-col p-0 gap-0 bg-background/95 backdrop-blur-xl border-none shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/20">
                <div className="font-medium truncate flex-1 pr-4">{previewAsset?.name}</div>
                <DialogClose asChild>
                    <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full hover:bg-black/10 dark:hover:bg-white/10">
                        <X className="h-4 w-4" />
                    </Button>
                </DialogClose>
            </div>
            <div className="flex-1 flex items-center justify-center p-4 min-h-[300px] bg-black/5 dark:bg-white/5">
                {previewAsset && renderPreviewContent(previewAsset)}
            </div>
            <div className="px-4 py-3 border-t bg-muted/20 flex justify-between items-center">
                <div className="text-xs text-muted-foreground">
                    {previewAsset && (
                        <>
                         {formatSize(previewAsset.size)} • {format(previewAsset.createdAt, 'PP p')}
                        </>
                    )}
                </div>
                {previewAsset && (
                     <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => handleOpenFile(previewAsset.path)} className="h-8 text-xs">
                            <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                            打开
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => handleExport(previewAsset)} className="h-8 text-xs">
                            <Download className="h-3.5 w-3.5 mr-1.5" />
                            导出
                        </Button>
                    </div>
                )}
            </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
