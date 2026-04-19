import { convertFileSrc } from "@tauri-apps/api/core"
import {
  appDataDir,
  basename,
  dirname,
  extname,
  join,
} from "@tauri-apps/api/path"
import {
  copyFile,
  exists,
  mkdir,
  remove,
  rename,
  stat,
} from "@tauri-apps/plugin-fs"
import { open } from "@tauri-apps/plugin-shell"

import { Asset, AssetType } from "../types/asset"

const ASSETS_DIR = "assets"

export const getAssetsDir = async (): Promise<string> => {
  const appData = await appDataDir()
  return await join(appData, ASSETS_DIR)
}

export const initializeAssetsDirectory = async (): Promise<string> => {
  const assetsPath = await getAssetsDir()
  const dirExists = await exists(assetsPath)
  if (!dirExists) {
    await mkdir(assetsPath, { recursive: true })
  }
  return assetsPath
}

const getAssetType = (filename: string): AssetType => {
  const ext = filename.split(".").pop()?.toLowerCase()
  if (!ext) return "other"

  const imageExts = ["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "ico"]
  const videoExts = ["mp4", "webm", "mov", "avi", "mkv"]
  const audioExts = ["mp3", "wav", "ogg", "m4a", "flac"]
  const docExts = [
    "pdf",
    "txt",
    "md",
    "doc",
    "docx",
    "xls",
    "xlsx",
    "ppt",
    "pptx",
    "csv",
    "json",
  ]

  if (imageExts.includes(ext)) return "image"
  if (videoExts.includes(ext)) return "video"
  if (audioExts.includes(ext)) return "audio"
  if (docExts.includes(ext)) return "document"
  return "other"
}

export const importAssets = async (sourcePaths: string[]): Promise<Asset[]> => {
  const assetsDir = await initializeAssetsDirectory()
  const assets: Asset[] = []

  for (const srcPath of sourcePaths) {
    try {
      // Get file info
      const filename = await basename(srcPath)
      // Generate a unique filename to prevent collisions
      const ext = await extname(srcPath)
      const nameWithoutExt = filename.replace(`.${ext}`, "")
      const uniqueFilename = `${nameWithoutExt}-${Date.now()}.${ext}`
      const destPath = await join(assetsDir, uniqueFilename)

      // Copy file
      await copyFile(srcPath, destPath)

      // Get metadata
      const fileStat = await stat(destPath)

      assets.push({
        id: crypto.randomUUID(),
        name: filename, // Keep original name for display
        path: destPath,
        type: getAssetType(filename),
        size: fileStat.size,
        createdAt: Date.now(),
      })
    } catch (error) {
      console.error(`Failed to import asset ${srcPath}:`, error)
    }
  }

  return assets
}

export const deleteAssetFile = async (path: string): Promise<void> => {
  try {
    if (await exists(path)) {
      await remove(path)
    }
  } catch (error) {
    console.error(`Failed to delete asset file ${path}:`, error)
    throw error
  }
}

export const renameAssetFile = async (
  oldPath: string,
  newName: string
): Promise<string> => {
  try {
    const dir = await getAssetsDir()
    const ext = await extname(oldPath)
    // Ensure new name has the same extension or handle it
    let finalName = newName
    if (!finalName.endsWith(`.${ext}`)) {
      finalName = `${finalName}.${ext}`
    }
    const newPath = await join(dir, finalName)

    await rename(oldPath, newPath)
    return newPath
  } catch (error) {
    console.error(
      `Failed to rename asset file ${oldPath} to ${newName}:`,
      error
    )
    throw error
  }
}

export const getAssetUrl = (path: string): string => {
  return convertFileSrc(path)
}

export const openAsset = async (path: string): Promise<void> => {
  try {
    await open(path)
  } catch (error) {
    console.error(`Failed to open asset ${path}:`, error)
    throw error
  }
}

export const revealAsset = async (path: string): Promise<void> => {
  try {
    // In Tauri, opening a directory opens the file explorer
    const dir = await dirname(path)
    await open(dir)
  } catch (error) {
    console.error(`Failed to reveal asset ${path}:`, error)
    throw error
  }
}
