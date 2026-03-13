"use client"

import { useCallback, useEffect, useState } from "react"
import logo from "@/assets/logo.png"
import { Globe, Mic, Sailboat } from "lucide-react"
import { WindowTitlebar } from "tauri-controls"

import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarLabel,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from "@/components/ui/menubar"

import { AboutDialog } from "./about-dialog"
import { MenuModeToggle } from "./menu-mode-toggle"
import { Dialog, DialogTrigger } from "./ui/dialog"

export function Menu() {
  const closeWindow = useCallback(async () => {
    const { getCurrent } = await import("@tauri-apps/plugin-window")

    getCurrent().close()
  }, [])

  return (
    <WindowTitlebar
    // controlsOrder="platform"
    // windowControlsProps={{ platform: "macos", className: "" }}
    >
      <Menubar className="rounded-none border-b border-none pl-2 lg:pl-3">
        <MenubarMenu>
          <div className="inline-flex h-fit w-fit items-center text-cyan-500">
            <Sailboat className="h-5 w-5" />
          </div>
        </MenubarMenu>

        <MenubarMenu>
          <MenubarTrigger className="font-bold">App</MenubarTrigger>
          <Dialog modal={false}>
            <MenubarContent>
              <DialogTrigger asChild>
                <MenubarItem>关于应用</MenubarItem>
              </DialogTrigger>

              <MenubarSeparator />
              <MenubarItem>
                首选项... <MenubarShortcut>⌘,</MenubarShortcut>
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem>
                隐藏 Igent... <MenubarShortcut>⌘H</MenubarShortcut>
              </MenubarItem>
              <MenubarItem>
                隐藏其他... <MenubarShortcut>⇧⌘H</MenubarShortcut>
              </MenubarItem>
              <MenubarShortcut />
              <MenubarItem onClick={closeWindow}>
                退出 Igent <MenubarShortcut>⌘Q</MenubarShortcut>
              </MenubarItem>
            </MenubarContent>
            <AboutDialog />
          </Dialog>
        </MenubarMenu>
        <MenubarMenu>
          <MenubarTrigger className="relative">文件</MenubarTrigger>
          <MenubarContent>
            <MenubarSub>
              <MenubarSubTrigger>新建</MenubarSubTrigger>
              <MenubarSubContent className="w-[230px]">
                <MenubarItem>
                  播放列表 <MenubarShortcut>⌘N</MenubarShortcut>
                </MenubarItem>
                <MenubarItem disabled>
                  从选择创建播放列表 <MenubarShortcut>⇧⌘N</MenubarShortcut>
                </MenubarItem>
                <MenubarItem>
                  智能播放列表... <MenubarShortcut>⌥⌘N</MenubarShortcut>
                </MenubarItem>
                <MenubarItem>播放列表文件夹</MenubarItem>
                <MenubarItem disabled>Genius 播放列表</MenubarItem>
              </MenubarSubContent>
            </MenubarSub>
            <MenubarItem>
              打开流 URL... <MenubarShortcut>⌘U</MenubarShortcut>
            </MenubarItem>
            <MenubarItem>
              关闭窗口 <MenubarShortcut>⌘W</MenubarShortcut>
            </MenubarItem>
            <MenubarSeparator />
            <MenubarSub>
              <MenubarSubTrigger>资料库</MenubarSubTrigger>
              <MenubarSubContent>
                <MenubarItem>更新云端资料库</MenubarItem>
                <MenubarItem>更新 Genius</MenubarItem>
                <MenubarSeparator />
                <MenubarItem>整理资料库...</MenubarItem>
                <MenubarItem>导出资料库...</MenubarItem>
                <MenubarSeparator />
                <MenubarItem>导入播放列表...</MenubarItem>
                <MenubarItem disabled>导出播放列表...</MenubarItem>
                <MenubarItem>显示重复项目</MenubarItem>
                <MenubarSeparator />
                <MenubarItem>获取专辑封面</MenubarItem>
                <MenubarItem disabled>获取轨道名称</MenubarItem>
              </MenubarSubContent>
            </MenubarSub>
            <MenubarItem>
              导入... <MenubarShortcut>⌘O</MenubarShortcut>
            </MenubarItem>
            <MenubarItem disabled>刻录播放列表到光盘...</MenubarItem>
            <MenubarSeparator />
            <MenubarItem>
              在访达中显示 <MenubarShortcut>⇧⌘R</MenubarShortcut>{" "}
            </MenubarItem>
            <MenubarItem>转换</MenubarItem>
            <MenubarSeparator />
            <MenubarItem>页面设置...</MenubarItem>
            <MenubarItem disabled>
              打印... <MenubarShortcut>⌘P</MenubarShortcut>
            </MenubarItem>
          </MenubarContent>
        </MenubarMenu>
        <MenubarMenu>
          <MenubarTrigger>编辑</MenubarTrigger>
          <MenubarContent>
            <MenubarItem disabled>
              撤销 <MenubarShortcut>⌘Z</MenubarShortcut>
            </MenubarItem>
            <MenubarItem disabled>
              重做 <MenubarShortcut>⇧⌘Z</MenubarShortcut>
            </MenubarItem>
            <MenubarSeparator />
            <MenubarItem disabled>
              剪切 <MenubarShortcut>⌘X</MenubarShortcut>
            </MenubarItem>
            <MenubarItem disabled>
              复制 <MenubarShortcut>⌘C</MenubarShortcut>
            </MenubarItem>
            <MenubarItem disabled>
              粘贴 <MenubarShortcut>⌘V</MenubarShortcut>
            </MenubarItem>
            <MenubarSeparator />
            <MenubarItem>
              全选 <MenubarShortcut>⌘A</MenubarShortcut>
            </MenubarItem>
            <MenubarItem disabled>
              取消全选 <MenubarShortcut>⇧⌘A</MenubarShortcut>
            </MenubarItem>
            <MenubarSeparator />
            <MenubarItem>
              智能听写...{" "}
              <MenubarShortcut>
                <Mic className="h-4 w-4" />
              </MenubarShortcut>
            </MenubarItem>
            <MenubarItem>
              表情与符号{" "}
              <MenubarShortcut>
                <Globe className="h-4 w-4" />
              </MenubarShortcut>
            </MenubarItem>
          </MenubarContent>
        </MenubarMenu>
        <MenubarMenu>
          <MenubarTrigger>视图</MenubarTrigger>
          <MenubarContent>
            <MenubarCheckboxItem>显示待播清单</MenubarCheckboxItem>
            <MenubarCheckboxItem checked>显示歌词</MenubarCheckboxItem>
            <MenubarSeparator />
            <MenubarItem inset disabled>
              显示状态栏
            </MenubarItem>
            <MenubarSeparator />
            <MenubarItem inset>隐藏侧边栏</MenubarItem>
            <MenubarItem disabled inset>
              进入全屏
            </MenubarItem>
          </MenubarContent>
        </MenubarMenu>
        <MenubarMenu>
          <MenubarTrigger>账户</MenubarTrigger>
          <MenubarContent forceMount>
            <MenubarLabel inset>切换账户</MenubarLabel>
            <MenubarSeparator />
            <MenubarRadioGroup value="benoit">
              <MenubarRadioItem value="andy">Andy</MenubarRadioItem>
              <MenubarRadioItem value="benoit">Benoit</MenubarRadioItem>
              <MenubarRadioItem value="Luis">Luis</MenubarRadioItem>
            </MenubarRadioGroup>
            <MenubarSeparator />
            <MenubarItem inset>管理家庭...</MenubarItem>
            <MenubarSeparator />
            <MenubarItem inset>添加账户...</MenubarItem>
          </MenubarContent>
        </MenubarMenu>

        <MenuModeToggle />
      </Menubar>
    </WindowTitlebar>
  )
}
