import { open } from "@tauri-apps/plugin-dialog"
import { useSettingsStore, type SchemaItem } from "@/stores/settingsStore"
import { useChatStore } from "@/stores/chatStore"
import { useTheme } from "next-themes"
import { Folder } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Switch } from "@/components/ui/switch"

export function SettingsItem({ item }: { item: SchemaItem }) {
  const { getValue, setValue } = useSettingsStore()
  const { setTheme } = useTheme()

  const value = getValue(item.key)

  const handleChange = (v: unknown) => {
    setValue(item.key, v)
    if (item.key === "appearance.theme" && typeof v === "string") {
      setTheme(v)
    }
    if (item.key === "general.workingDirectory" && typeof v === "string") {
      useChatStore.getState().setWorkingDirectory(v)
    }
  }

  return (
    <div className="flex items-center justify-between gap-6 px-4 py-3">
      <div className="min-w-0 flex-1">
        <Label className="text-[13px] font-medium">{item.title}</Label>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground/70">
          {item.description}
        </p>
      </div>
      <div className="shrink-0">{renderControl(item, value, handleChange)}</div>
    </div>
  )
}

function renderControl(
  item: SchemaItem,
  value: unknown,
  onChange: (v: unknown) => void
) {
  switch (item.type) {
    case "string":
      return (
        <Input
          type={item.secret ? "password" : "text"}
          placeholder={item.placeholder}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 w-56 text-xs"
        />
      )

    case "number":
      return (
        <Input
          type="number"
          placeholder={item.placeholder}
          value={value != null ? String(value) : ""}
          min={item.min}
          max={item.max}
          step={item.step}
          onChange={(e) => {
            const num = parseFloat(e.target.value)
            onChange(Number.isNaN(num) ? item.default : num)
          }}
          className="h-8 w-32 text-xs"
        />
      )

    case "boolean":
      return (
        <Switch
          checked={!!value}
          onCheckedChange={(checked) => onChange(checked)}
        />
      )

    case "enum":
      return (
        <RadioGroup
          value={typeof value === "string" ? value : String(item.default)}
          onValueChange={onChange}
          className="flex gap-3"
        >
          {item.enum?.map((opt, i) => (
            <div key={opt} className="flex items-center space-x-1.5">
              <RadioGroupItem value={opt} id={`${item.key}-${opt}`} className="h-3.5 w-3.5" />
              <Label htmlFor={`${item.key}-${opt}`} className="cursor-pointer text-xs">
                {item.enumLabels?.[i] ?? opt}
              </Label>
            </div>
          ))}
        </RadioGroup>
      )

    case "directory":
      return (
        <DirectoryPicker
          value={typeof value === "string" ? value : ""}
          placeholder={item.placeholder}
          onChange={onChange}
        />
      )

    default:
      return null
  }
}

function DirectoryPicker({
  value,
  placeholder,
  onChange,
}: {
  value: string
  placeholder?: string
  onChange: (v: unknown) => void
}) {
  const pick = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "选择目录",
      defaultPath: value || undefined,
    })
    if (typeof selected === "string") {
      onChange(selected)
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Input
        readOnly
        value={value}
        placeholder={placeholder}
        onClick={pick}
        className="h-8 w-56 cursor-pointer text-xs"
      />
      <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" onClick={pick}>
        <Folder className="h-3.5 w-3.5" />
      </Button>
    </div>
  )
}
