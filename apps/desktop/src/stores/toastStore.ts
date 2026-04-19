import { create } from "zustand"

export interface ToastItem {
  id: string
  title?: string
  description: string
  variant?: "default" | "destructive"
  duration?: number
}

interface ToastState {
  toasts: ToastItem[]
  addToast: (toast: Omit<ToastItem, "id">) => void
  removeToast: (id: string) => void
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],

  addToast: (toast) => {
    const id = crypto.randomUUID()
    const item: ToastItem = { ...toast, id }
    set((state) => ({ toasts: [...state.toasts, item] }))

    const duration = toast.duration ?? 5000
    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }))
    }, duration)
  },

  removeToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }))
  },
}))

export function toast(opts: Omit<ToastItem, "id">) {
  useToastStore.getState().addToast(opts)
}
