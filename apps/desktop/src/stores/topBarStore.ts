import { create } from "zustand"
import type { ReactNode } from "react"

interface TopBarState {
  title: ReactNode
  actions: ReactNode
  leftExtras: ReactNode
  setTitle: (title: ReactNode) => void
  setActions: (actions: ReactNode) => void
  setLeftExtras: (leftExtras: ReactNode) => void
  clear: () => void
}

export const useTopBarStore = create<TopBarState>((set) => ({
  title: null,
  actions: null,
  leftExtras: null,
  setTitle: (title) => set({ title }),
  setActions: (actions) => set({ actions }),
  setLeftExtras: (leftExtras) => set({ leftExtras }),
  clear: () => set({ title: null, actions: null, leftExtras: null }),
}))
