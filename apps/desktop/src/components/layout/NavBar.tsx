import { PageType, useNavigationStore } from "@/stores/navigationStore"
import {
  CreditCard,
  Folder,
  ListTodo,
  LogOut,
  MessageSquare,
  Moon,
  Puzzle,
  Settings,
  Sun,
  User,
  UserRound,
} from "lucide-react"
import { useTheme } from "next-themes"

import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"

interface NavItemProps {
  icon: React.ReactNode
  label: string
  isActive: boolean
  onClick: () => void
}

function NavItem({ icon, label, isActive, onClick }: NavItemProps) {
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              "h-8 w-8 rounded-lg transition-colors",
              isActive
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            )}
            onClick={onClick}
          >
            {icon}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={10}>
          {label}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme()

  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
            <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            <span className="sr-only">切换主题</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={10}>
          {theme === "dark" ? "亮色模式" : "暗色模式"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

function UserNav() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="relative h-8 w-8 rounded-full p-0 transition-colors hover:opacity-80"
        >
          <Avatar className="h-8 w-8">
            <AvatarImage src="/avatars/01.png" alt="@user" />
            <AvatarFallback className="text-xs">U</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-56"
        align="end"
        forceMount
        side="right"
        sideOffset={10}
      >
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-medium leading-none">用户</p>
            <p className="text-xs leading-none text-muted-foreground">
              user@example.com
            </p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem>
          <User className="mr-2 h-4 w-4" />
          <span>个人资料</span>
        </DropdownMenuItem>
        <DropdownMenuItem>
          <CreditCard className="mr-2 h-4 w-4" />
          <span>订阅</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem>
          <LogOut className="mr-2 h-4 w-4" />
          <span>退出登录</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const mainNavItems: { page: PageType; icon: React.ReactNode; label: string }[] =
  [
    {
      page: "chat",
      icon: <MessageSquare className="h-4 w-4" />,
      label: "对话",
    },
    {
      page: "avatar",
      icon: <UserRound className="h-4 w-4" />,
      label: "角色",
    },
    {
      page: "tasks",
      icon: <ListTodo className="h-4 w-4" />,
      label: "任务",
    },
    {
      page: "assets",
      icon: <Folder className="h-4 w-4" />,
      label: "资产",
    },
    {
      page: "plugins",
      icon: <Puzzle className="h-4 w-4" />,
      label: "插件",
    },
    {
      page: "settings",
      icon: <Settings className="h-4 w-4" />,
      label: "设置",
    },
  ]

export function NavBar() {
  const { currentPage, setCurrentPage } = useNavigationStore()

  return (
    <div className="flex h-full w-[50px] min-w-[50px] flex-col items-center py-2">
      {/* 1. 主导航项 */}
      <nav className="mt-2 flex flex-col items-center gap-1.5">
        {mainNavItems.map((item) => (
          <NavItem
            key={item.page}
            icon={item.icon}
            label={item.label}
            isActive={currentPage === item.page}
            onClick={() => setCurrentPage(item.page)}
          />
        ))}
      </nav>

      {/* 2. 弹性空隙 */}
      <div className="flex-1" />

      {/* 3. 底部：主题切换 + 用户头像 */}
      <div className="flex flex-col items-center gap-2 pb-2">
        <ThemeToggle />
        <UserNav />
      </div>
    </div>
  )
}
