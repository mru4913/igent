import { useEffect, useState } from "react"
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
      return <NumberInput item={item} value={value} onChange={onChange} />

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

function NumberInput({
  item,
  value,
  onChange,
}: {
  item: SchemaItem
  value: unknown
  onChange: (v: unknown) => void
}) {
  const [draft, setDraft] = useState(() =>
    value != null && !Number.isNaN(Number(value)) ? String(value) : ""
  )

  useEffect(() => {
    const next =
      value != null && !Number.isNaN(Number(value)) ? String(value) : ""
    setDraft((prev) => {
      if (prev === next) return prev
      const prevNum = parseFloat(prev)
      if (!Number.isNaN(prevNum) && prevNum === Number(next)) return prev
      return next
    })
  }, [value])

  const commit = (raw: string) => {
    const trimmed = raw.trim()
    if (trimmed === "") {
      const fallback =
        typeof item.min === "number" ? item.min : (item.default as number)
      onChange(fallback)
      setDraft(String(fallback))
      return
    }
    const num = parseFloat(trimmed)
    if (Number.isNaN(num)) {
      setDraft(value != null ? String(value) : "")
      return
    }
    const clamped = Math.min(
      Math.max(num, item.min ?? -Infinity),
      item.max ?? Infinity
    )
    onChange(clamped)
    setDraft(String(clamped))
  }

  return (
    <Input
      type="number"
      inputMode="decimal"
      placeholder={item.placeholder}
      value={draft}
      min={item.min}
      max={item.max}
      step={item.step}
      onChange={(e) => {
        const raw = e.target.value
        setDraft(raw)
        if (raw.trim() === "") return
        const num = parseFloat(raw)
        if (!Number.isNaN(num)) {
          onChange(num)
        }
      }}
      onBlur={(e) => commit(e.target.value)}
      className="h-8 w-32 text-xs"
    />
  )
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
