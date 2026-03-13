import { ScrollArea } from "@/components/ui/scroll-area"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { useSettingsStore } from "@/stores/settingsStore"
import { open } from "@tauri-apps/plugin-shell"
import { open as openDialog } from "@tauri-apps/plugin-dialog"
import { useTheme } from "next-themes"
import { FileJson, Construction } from "lucide-react"

function SettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <h3 className="font-medium mb-4">{title}</h3>
      {children}
    </div>
  )
}

function ComingSoonPlaceholder({ description }: { description: string }) {
  return (
    <div className="flex items-center gap-3 text-muted-foreground py-2">
      <Construction className="h-5 w-5 shrink-0" />
      <span className="text-sm">{description}</span>
    </div>
  )
}

// Model options per provider
const MODEL_OPTIONS: Record<string, string[]> = {
  openai: ['gpt-4o', 'gpt-4-turbo', 'gpt-3.5-turbo', 'o1', 'o1-mini'],
  anthropic: ['claude-sonnet-4-20250514', 'claude-3-5-sonnet-20241022', 'claude-3-haiku-20240307'],
  ollama: ['llama3.1', 'mistral', 'codellama', 'deepseek-coder'],
}

export default function SettingsPage() {
  const {
    theme: storeTheme,
    transparentWindow,
    llm,
    tools,
    memory,
    gateway,
    updateSettings,
    updateLLM,
    updateTools,
    updateMemory,
    updateGateway,
    openSettingsFile,
  } = useSettingsStore()

  const { setTheme, theme } = useTheme()

  const handleChangeMemoryPath = async () => {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: memory.memoriesPath || undefined,
    });
    if (selected && typeof selected === 'string') {
      updateMemory({ memoriesPath: selected });
    }
  };

  const handleOpenMemoryDirectory = async () => {
    if (memory.memoriesPath) {
      await open(memory.memoriesPath);
    }
  };

  const handleThemeChange = (val: string) => {
    setTheme(val)
    updateSettings({ theme: val })
  }

  const handleProviderChange = (provider: string) => {
    const models = MODEL_OPTIONS[provider] || []
    updateLLM({
      provider: provider as 'openai' | 'anthropic' | 'ollama',
      model: models[0] || '',
    })
  }

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="border-b p-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">设置</h1>
        <Button variant="outline" size="sm" onClick={openSettingsFile} title="打开 settings.json">
          <FileJson className="mr-2 h-4 w-4" />
          打开配置文件
        </Button>
      </div>

      {/* Settings Content */}
      <ScrollArea className="flex-1 p-4">
        <div className="max-w-2xl mx-auto space-y-6">
          {/* Memory Configuration */}
          <SettingsSection title="记忆配置">
            <div className="space-y-4">
              <div className="grid gap-2">
                <Label>记忆路径</Label>
                <div className="flex gap-2">
                  <Input readOnly value={memory.memoriesPath} placeholder="选择记忆文件夹..." />
                  <Button variant="outline" onClick={handleChangeMemoryPath}>更改...</Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  您的 AI 记忆存储位置。
                </p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={handleOpenMemoryDirectory} disabled={!memory.memoriesPath}>
                  打开记忆目录
                </Button>
              </div>
            </div>
          </SettingsSection>

          {/* AI Model Configuration */}
          <SettingsSection title="AI 模型配置">
            <div className="space-y-4">
              <div className="grid gap-2">
                <Label>提供商</Label>
                <Select value={llm.provider} onValueChange={handleProviderChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="选择提供商" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="openai">OpenAI</SelectItem>
                    <SelectItem value="anthropic">Anthropic</SelectItem>
                    <SelectItem value="ollama">Ollama</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label>模型</Label>
                <Select value={llm.model} onValueChange={(val) => updateLLM({ model: val })}>
                  <SelectTrigger>
                    <SelectValue placeholder="选择模型" />
                  </SelectTrigger>
                  <SelectContent>
                    {(MODEL_OPTIONS[llm.provider] || []).map((model) => (
                      <SelectItem key={model} value={model}>{model}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label>API 密钥</Label>
                <Input
                  type="password"
                  placeholder="sk-..."
                  value={llm.apiKey}
                  onChange={(e) => updateLLM({ apiKey: e.target.value })}
                />
              </div>

              <div className="grid gap-2">
                <Label>Base URL (可选)</Label>
                <Input
                  placeholder="https://api.openai.com/v1"
                  value={llm.baseUrl}
                  onChange={(e) => updateLLM({ baseUrl: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  自定义 API 端点。留空使用默认地址。
                </p>
              </div>
            </div>
          </SettingsSection>

          {/* Tool Permissions */}
          <SettingsSection title="工具权限">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <Label>I-Vision (屏幕控制)</Label>
                  <p className="text-xs text-muted-foreground">允许智能体查看和控制屏幕</p>
                </div>
                <Switch
                  checked={tools.ivisionEnabled}
                  onCheckedChange={(checked) => updateTools({ ivisionEnabled: checked })}
                />
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <div>
                  <Label>I-Auth (Cookie 桥接)</Label>
                  <p className="text-xs text-muted-foreground">允许智能体访问浏览器 Cookie</p>
                </div>
                <Switch
                  checked={tools.iauthEnabled}
                  onCheckedChange={(checked) => updateTools({ iauthEnabled: checked })}
                />
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <div>
                  <Label>CLI 工具</Label>
                  <p className="text-xs text-muted-foreground">允许智能体执行 Shell 命令</p>
                </div>
                <Switch
                  checked={tools.cliEnabled}
                  onCheckedChange={(checked) => updateTools({ cliEnabled: checked })}
                />
              </div>
            </div>
          </SettingsSection>

          {/* Device Pairing */}
          <SettingsSection title="设备配对">
            <ComingSoonPlaceholder description="设备配对功能正在开发中，敬请期待。" />
          </SettingsSection>

          {/* Gateway Status */}
          <SettingsSection title="网关状态">
            <div className="space-y-4">
              <div className="grid gap-2">
                <Label>地址</Label>
                <div className="flex gap-2">
                  <Input
                    className="flex-1"
                    value={gateway.host}
                    onChange={(e) => updateGateway({ host: e.target.value })}
                    placeholder="127.0.0.1"
                  />
                  <Input
                    className="w-28"
                    type="number"
                    value={gateway.port}
                    onChange={(e) => updateGateway({ port: parseInt(e.target.value) || 18793 })}
                    placeholder="18793"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Gateway WebSocket 连接地址。
                </p>
              </div>
              <ComingSoonPlaceholder description="网关运行状态监控正在开发中。" />
            </div>
          </SettingsSection>

          {/* Appearance */}
          <SettingsSection title="外观">
            <div className="space-y-4">
              <div>
                <Label className="mb-2 block">主题</Label>
                <RadioGroup
                  value={theme}
                  onValueChange={handleThemeChange}
                  className="flex gap-4"
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="light" id="light" />
                    <Label htmlFor="light">浅色</Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="dark" id="dark" />
                    <Label htmlFor="dark">深色</Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="system" id="system" />
                    <Label htmlFor="system">系统</Label>
                  </div>
                </RadioGroup>
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <Label>透明窗口</Label>
                <Switch
                  checked={transparentWindow}
                  onCheckedChange={(checked) => updateSettings({ transparentWindow: checked })}
                />
              </div>
            </div>
          </SettingsSection>
        </div>
      </ScrollArea>
    </div>
  )
}
