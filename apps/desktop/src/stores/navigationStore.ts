import { create } from "zustand"

export type PageType =
  | "chat"
  | "avatar"
  | "tasks"
  | "assets"
  | "plugins"
  | "settings"

interface NavigationState {
  currentPage: PageType
  setCurrentPage: (page: PageType) => void
}

export const useNavigationStore = create<NavigationState>((set) => ({
  currentPage: "chat",
  setCurrentPage: (page) => set({ currentPage: page }),
}))
