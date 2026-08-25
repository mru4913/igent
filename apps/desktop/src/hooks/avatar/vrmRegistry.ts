import type { VRM } from "@pixiv/three-vrm"
import { create } from "zustand"

// Module-level registry so DOM-side panels can read the currently-loaded VRM
// without piercing the r3f Canvas boundary. Updated by VRMAvatar on mount.
//
// 命名上刻意不叫 `useXxxStore`：这里保存的是单例引用（R3F Canvas 内的 VRM
// 实例），而非业务状态；与 avatarStore / chatStore 的职责正交，用 Registry
// 命名表达「这是跨边界共享的实例引用表」。
interface VRMRegistryState {
  vrm: VRM | null
  setVrm: (vrm: VRM | null) => void
}

export const useVRMRegistry = create<VRMRegistryState>((set) => ({
  vrm: null,
  setVrm: (vrm) => set({ vrm }),
}))
