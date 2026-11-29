import { useEffect, useRef, useState } from 'react'
import type { AppEvent } from '../types'

export function useEvents(onEvent?: (event: AppEvent) => void) {
  const [events, setEvents] = useState<AppEvent[]>([])
  const callback = useRef(onEvent)
  callback.current = onEvent

  useEffect(() => {
    let ws: WebSocket | null = null
    let timer: number | undefined
    let closed = false

    const connect = () => {
      if (closed) return
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      ws = new WebSocket(`${protocol}//${location.host}/ws`)
      ws.onmessage = msg => {
        try {
          const event = JSON.parse(msg.data) as AppEvent
          setEvents(prev => [...prev.slice(-199), event])
          callback.current?.(event)
        } catch { /* ignore */ }
      }
      ws.onclose = () => { if (!closed) timer = window.setTimeout(connect, 2000) }
      ws.onerror = () => ws?.close()
    }
    connect()
    return () => {
      closed = true
      if (timer) window.clearTimeout(timer)
      ws?.close()
    }
  }, [])

  return events
}
