import { MessageSquare, ListTodo, Brain, Folder, Settings, Moon, Sun, User, CreditCard, Bell, LogOut } from "lucide-react"
import { useTheme } from "next-themes"
import { cn } from "@/lib/utils"
import { useNavigationStore, PageType } from "@/stores/navigationStore"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

interface SidebarItemProps {
  icon: React.ReactNode
  label: string
  page: PageType
  isActive: boolean
  onClick: () => void
}

function SidebarItem({ icon, label, isActive, onClick }: SidebarItemProps) {
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              "h-[34px] w-[34px] rounded-full transition-all duration-200 ease-in-out",
              isActive
                ? "bg-black/5 dark:bg-white/10 text-primary"
                : "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 hover:text-foreground"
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
            className="h-[34px] w-[34px] rounded-full text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 hover:text-foreground transition-all duration-200 ease-in-out"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            <Sun className="h-[18px] w-[18px] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
            <Moon className="absolute h-[18px] w-[18px] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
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
        <Button variant="ghost" className="relative h-8 w-8 rounded-full transition-all duration-200 ease-in-out hover:opacity-80">
          <Avatar className="h-8 w-8">
            <AvatarImage src="/avatars/01.png" alt="@user" />
            <AvatarFallback>U</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="end" forceMount side="right" sideOffset={10}>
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
          <span>账单</span>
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

export function Sidebar() {
  const { currentPage, setCurrentPage } = useNavigationStore()

  const navItems: { page: PageType; icon: React.ReactNode; label: string }[] = [
    { page: "chat", icon: <MessageSquare className="h-[18px] w-[18px]" />, label: "对话" },
    { page: "tasks", icon: <ListTodo className="h-[18px] w-[18px]" />, label: "任务" },
    { page: "memory", icon: <Brain className="h-[18px] w-[18px]" />, label: "记忆" },
    { page: "assets", icon: <Folder className="h-[18px] w-[18px]" />, label: "资产" },
  ]

  return (
    <div className="flex h-full w-[52px] flex-col items-center border-r bg-background py-4">
      {/* Logo */}
      <div className="mb-6 flex h-[34px] w-[34px] items-center justify-center rounded-full bg-primary text-primary-foreground font-bold text-lg">
        I
      </div>

      {/* Navigation Items */}
      <nav className="flex flex-1 flex-col items-center gap-4">
        {navItems.map((item) => (
          <SidebarItem
            key={item.page}
            page={item.page}
            icon={item.icon}
            label={item.label}
            isActive={currentPage === item.page}
            onClick={() => setCurrentPage(item.page)}
          />
        ))}
      </nav>

      {/* Bottom Actions */}
      <div className="mt-auto flex flex-col items-center gap-2">
        <SidebarItem
          icon={<Settings className="h-[18px] w-[18px]" />}
          label="设置"
          page="settings"
          isActive={currentPage === "settings"}
          onClick={() => setCurrentPage("settings")}
        />
        <ThemeToggle />
        <UserNav />
      </div>
    </div>
  )
}
