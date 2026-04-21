import { useEffect } from "react"
import type { ReactNode } from "react"
import { useTopBarStore } from "@/stores/topBarStore"

export function useTopBar({
  title,
  actions,
  leftExtras,
}: {
  title: ReactNode
  actions?: ReactNode
  leftExtras?: ReactNode
}) {
  const setTitle = useTopBarStore((s) => s.setTitle)
  const setActions = useTopBarStore((s) => s.setActions)
  const setLeftExtras = useTopBarStore((s) => s.setLeftExtras)
  const clear = useTopBarStore((s) => s.clear)

  useEffect(() => {
    setTitle(title)
    return () => { setTitle(null) }
  }, [title, setTitle])

  useEffect(() => {
    setActions(actions ?? null)
    return () => { setActions(null) }
  }, [actions, setActions])

  useEffect(() => {
    setLeftExtras(leftExtras ?? null)
    return () => { setLeftExtras(null) }
  }, [leftExtras, setLeftExtras])

  useEffect(() => {
    return () => clear()
  }, [clear])
}
