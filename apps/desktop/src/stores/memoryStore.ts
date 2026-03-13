import { create } from 'zustand';
import { useSettingsStore } from './settingsStore';
import * as fileService from '../services/fs';
import { FileNode, MemoryMetadata, parseFrontmatter, stringifyFrontmatter } from '../services/fs';

interface MemoryState {
  fileTree: FileNode[];
  memoryIndex: Record<string, MemoryMetadata>;
  selectedFile: string | null;
  selectedFileContent: string;
  isLoading: boolean;
  isSaving: boolean;
  sortOrder: 'name' | 'date' | 'date-desc';

  setSortOrder: (order: 'name' | 'date' | 'date-desc') => void;
  loadTree: () => Promise<void>;
  selectFile: (path: string | null) => Promise<void>;
  saveFile: (updates: { content?: string; metadata?: Partial<MemoryMetadata> }) => Promise<void>;
  createItem: (path: string, type: 'file' | 'folder') => Promise<void>;
  renameItem: (oldPath: string, newPath: string) => Promise<void>;
  deleteItem: (path: string) => Promise<void>;
  revealItem: (path: string) => Promise<void>;

  initWatcher: () => Promise<void>;
  disposeWatcher: () => void;
}

// Debounce helper
let saveTimeout: NodeJS.Timeout;
let watcherUnlisten: (() => void) | null = null;

export const useMemoryStore = create<MemoryState>((set, get) => ({
  fileTree: [],
  memoryIndex: {},
  selectedFile: null,
  selectedFileContent: '',
  isLoading: false,
  isSaving: false,
  sortOrder: 'name',

  setSortOrder: (order) => {
    set({ sortOrder: order });
    get().loadTree();
  },

  loadTree: async () => {
    const { memory: { memoriesPath } } = useSettingsStore.getState();
    const { sortOrder } = get();
    if (!memoriesPath) return;

    // Only show loading indicator if we don't have data yet
    if (get().fileTree.length === 0) {
      set({ isLoading: true });
    }

    try {
      await fileService.ensureDirectory(memoriesPath);
      const tree = await fileService.readDirRecursive(memoriesPath, sortOrder as any);

      // Build index
      const index: Record<string, MemoryMetadata> = {};

      // Helper to scan tree for metadata
      const scanNodes = async (nodes: FileNode[]) => {
        // Process in parallel with limit could be better, but Promise.all is fine for reasonable sizes
        const promises = nodes.map(async (node) => {
          if (node.type === 'file' && node.name.endsWith('.md')) {
            try {
              const content = await fileService.readFile(node.path);
              const { metadata } = parseFrontmatter(content);
              index[node.path] = metadata;
            } catch (e) {
              console.warn(`Failed to parse metadata for ${node.path}`, e);
            }
          } else if (node.type === 'folder' && node.children) {
            await scanNodes(node.children);
          }
        });
        await Promise.all(promises);
      };

      await scanNodes(tree);

      set({ fileTree: tree, memoryIndex: index });
    } catch (error) {
      console.error('Failed to load file tree:', error);
    } finally {
      set({ isLoading: false });
    }
  },

  initWatcher: async () => {
    const { memory: { memoriesPath } } = useSettingsStore.getState();
    if (!memoriesPath || watcherUnlisten) return;

    try {
      console.log('Starting file watcher on', memoriesPath);
      // We need to debounce the watcher events because a single save might trigger multiple events
      let reloadTimeout: NodeJS.Timeout;

      watcherUnlisten = await fileService.watchDirectory(memoriesPath, (event) => {
        // Ignore events if we are saving to prevent reload loops
        if (get().isSaving) {
          console.log('Ignoring watcher event during save:', event);
          return;
        }

        console.log('File watcher event:', event);

        if (reloadTimeout) clearTimeout(reloadTimeout);
        reloadTimeout = setTimeout(() => {
          console.log('File system change detected, reloading tree...');
          get().loadTree();
        }, 500); // 500ms debounce for watcher
      });
    } catch (e) {
      console.error("Failed to start watcher", e);
    }
  },

  disposeWatcher: () => {
    if (watcherUnlisten) {
      watcherUnlisten();
      watcherUnlisten = null;
    }
  },

  selectFile: async (path) => {
    if (!path) {
      set({ selectedFile: null, selectedFileContent: '' });
      return;
    }

    set({ isLoading: true });
    try {
      const content = await fileService.readFile(path);
      set({ selectedFile: path, selectedFileContent: content });
    } catch (error) {
      console.error('Failed to read file:', error);
      set({ selectedFile: null, selectedFileContent: '' });
    } finally {
      set({ isLoading: false });
    }
  },

  saveFile: async (updates) => {
    const { selectedFile, memoryIndex } = get();
    if (!selectedFile) return;

    set({ isSaving: true });

    // Optimistic update
    if (updates.content !== undefined) {
      set({ selectedFileContent: updates.content });
    }

    // If metadata is provided, update the index immediately
    if (updates.metadata) {
      set({ memoryIndex: { ...memoryIndex, [selectedFile]: { ...memoryIndex[selectedFile], ...updates.metadata } } });
    }

    if (saveTimeout) clearTimeout(saveTimeout);

    saveTimeout = setTimeout(async () => {
      try {
        // Get latest content from store
        const currentContent = get().selectedFileContent;
        let finalContent = currentContent;

        if (updates.metadata) {
          // If updating metadata, we reconstruct the file content using the latest body
          // and the latest metadata from the store
          const { body } = parseFrontmatter(currentContent);
          const currentMeta = get().memoryIndex[selectedFile] || {};
          finalContent = stringifyFrontmatter(currentMeta, body);

          // Also update the content in store to reflect the new frontmatter
          set({ selectedFileContent: finalContent });
        }

        // If we updated content (or both), check for metadata changes in the content
        if (updates.content !== undefined && !updates.metadata) {
          const { metadata: extractedMeta } = parseFrontmatter(finalContent);
          set(state => ({
            memoryIndex: { ...state.memoryIndex, [selectedFile]: extractedMeta }
          }));
        }

        await fileService.writeFile(selectedFile, finalContent);
      } catch (error) {
        console.error('Failed to save file:', error);
        // Could add toast notification here
      } finally {
        // Add a small delay before clearing isSaving to allow FS events to propagate
        setTimeout(() => {
          set({ isSaving: false });
        }, 200);
      }
    }, 800); // 800ms debounce
  },

  createItem: async (path, type) => {
    try {
      await fileService.createItem(path, type);
      await get().loadTree();
    } catch (error) {
      console.error('Failed to create item:', error);
      throw error;
    }
  },

  renameItem: async (oldPath, newPath) => {
    await fileService.renameItem(oldPath, newPath);
    const { selectedFile } = get();
    if (selectedFile === oldPath) {
      set({ selectedFile: newPath });
    }
    await get().loadTree();
  },

  deleteItem: async (path) => {
    await fileService.deleteItem(path);
    const { selectedFile } = get();
    if (selectedFile === path) {
      set({ selectedFile: null, selectedFileContent: '' });
    }
    await get().loadTree();
  },

  revealItem: async (path) => {
    await fileService.revealItem(path);
  }
}));
