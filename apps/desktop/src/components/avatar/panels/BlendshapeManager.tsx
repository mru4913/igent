import { useEffect, useMemo, useState } from "react"
import type { Mesh } from "three"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useVRMRegistry } from "@/hooks/avatar/vrmRegistry"

interface MorphEntry {
  key: string
  meshName: string
  morphName: string
  meshRef: Mesh
  index: number
}

// Mate BlendshapeManager 对位：扫描所有 SkinnedMesh 的 morphTargetDictionary，
// 拼 "meshName:morphName" 作唯一键。滑条调 morphTargetInfluences[i] 直接生效
// （不走 expressionManager，方便做形变细节）。
export function BlendshapeManager() {
  const vrm = useVRMRegistry((s) => s.vrm)
  const [values, setValues] = useState<Record<string, number>>({})
  const [filter, setFilter] = useState("")

  const entries = useMemo<MorphEntry[]>(() => {
    if (!vrm) return []
    const out: MorphEntry[] = []
    vrm.scene.traverse((obj) => {
      const mesh = obj as Mesh
      if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return
      const dict = (
        mesh as unknown as { morphTargetDictionary?: Record<string, number> }
      ).morphTargetDictionary
      if (!dict) return
      const meshName = mesh.name || "mesh"
      for (const [morphName, index] of Object.entries(dict)) {
        out.push({
          key: `${meshName}:${morphName}`,
          meshName,
          morphName,
          meshRef: mesh,
          index,
        })
      }
    })
    return out
  }, [vrm])

  useEffect(() => {
    const init: Record<string, number> = {}
    for (const e of entries) init[e.key] = 0
    setValues(init)
  }, [entries])

  const visible = entries.filter((e) =>
    filter
      ? e.morphName.toLowerCase().includes(filter.toLowerCase()) ||
        e.meshName.toLowerCase().includes(filter.toLowerCase())
      : true
  )

  const onChange = (entry: MorphEntry, v: number) => {
    const inf = (
      entry.meshRef as unknown as {
        morphTargetInfluences?: number[]
      }
    ).morphTargetInfluences
    if (!inf) return
    inf[entry.index] = v
    setValues((prev) => ({ ...prev, [entry.key]: v }))
  }

  const reset = () => {
    for (const e of entries) onChange(e, 0)
  }

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(values, null, 2)], {
      type: "application/json",
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "blendshapes.json"
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <div className="flex gap-2">
        <Input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="搜索形变名..."
          className="h-8 text-xs"
        />
        <Button size="sm" variant="outline" onClick={reset}>
          归零
        </Button>
        <Button size="sm" variant="outline" onClick={exportJson}>
          导出
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-auto pr-1">
        {visible.length === 0 && (
          <div className="text-xs text-muted-foreground">
            {vrm ? "无匹配形变" : "等待模型加载..."}
          </div>
        )}
        {visible.map((e) => (
          <div key={e.key} className="space-y-0.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate font-mono">{e.morphName}</span>
              <span className="text-muted-foreground">
                {(values[e.key] ?? 0).toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={values[e.key] ?? 0}
              onChange={(ev) => onChange(e, parseFloat(ev.target.value))}
              className="w-full"
            />
            <div className="truncate text-[9px] text-muted-foreground">
              {e.meshName}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
