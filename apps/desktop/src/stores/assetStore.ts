import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Asset, AssetType } from '../types/asset';
import { importAssets, deleteAssetFile, renameAssetFile } from '../services/assetService';

interface AssetState {
  assets: Asset[];
  searchQuery: string;
  selectedType: 'all' | AssetType;
  isLoading: boolean;

  // Actions
  setSearchQuery: (query: string) => void;
  setSelectedType: (type: 'all' | AssetType) => void;
  importFiles: (paths: string[]) => Promise<void>;
  deleteAsset: (id: string) => Promise<void>;
  renameAsset: (id: string, newName: string) => Promise<void>;
  addAssets: (newAssets: Asset[]) => void;
}

export const useAssetStore = create<AssetState>()(
  persist(
    (set, get) => ({
      assets: [],
      searchQuery: '',
      selectedType: 'all',
      isLoading: false,

      setSearchQuery: (query) => set({ searchQuery: query }),
      setSelectedType: (type) => set({ selectedType: type }),

      addAssets: (newAssets) => set((state) => ({
        assets: [...state.assets, ...newAssets]
      })),

      importFiles: async (paths) => {
        set({ isLoading: true });
        try {
          const newAssets = await importAssets(paths);
          set((state) => ({
            assets: [...state.assets, ...newAssets],
            isLoading: false
          }));
        } catch (error) {
          console.error('Failed to import assets:', error);
          set({ isLoading: false });
        }
      },

      deleteAsset: async (id) => {
        const asset = get().assets.find(a => a.id === id);
        if (!asset) return;

        try {
          await deleteAssetFile(asset.path);
          set((state) => ({
            assets: state.assets.filter((a) => a.id !== id)
          }));
        } catch (error) {
          console.error('Failed to delete asset:', error);
        }
      },

      renameAsset: async (id, newName) => {
        const asset = get().assets.find(a => a.id === id);
        if (!asset) return;

        try {
          const newPath = await renameAssetFile(asset.path, newName);
          set((state) => ({
            assets: state.assets.map((a) =>
              a.id === id ? { ...a, name: newName, path: newPath } : a
            )
          }));
        } catch (error) {
          console.error('Failed to rename asset:', error);
        }
      }
    }),
    {
      name: 'igent-asset-storage',
      partialize: (state) => ({ assets: state.assets }),
    }
  )
);
