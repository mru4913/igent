import { platform as tauriPlatform } from "@tauri-apps/plugin-os"

export type Platform = "macos" | "windows" | "linux" | "unknown"

let resolved: Platform | null = null

function resolve(): Platform {
  if (resolved) return resolved
  try {
    const raw = tauriPlatform()
    resolved =
      raw === "macos" ? "macos" :
      raw === "windows" ? "windows" :
      raw === "linux" ? "linux" :
      "unknown"
  } catch {
    resolved = "unknown"
  }
  return resolved
}

export function usePlatform(): Platform {
  return resolve()
}

export function getPlatform(): Platform {
  return resolve()
}
