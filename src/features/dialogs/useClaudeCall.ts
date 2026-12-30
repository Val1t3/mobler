import { useEffect, useRef } from 'react'

export type ClaudeCallResult<T> = { type: 'done'; answer: T } | { type: 'failed'; error: string } | { type: 'cancelled' }

export interface ClaudeCall {
  /** Runs a call to the relay, which `cancel` stops. Never throws. */
  run: <T>(call: (signal: AbortSignal) => Promise<T>) => Promise<ClaudeCallResult<T>>
  cancel: () => void
}

/** One call to Claude at a time, stopped when the dialog goes away. */
export function useClaudeCall(): ClaudeCall {
  const callRef = useRef<AbortController | null>(null)
  useEffect(() => () => callRef.current?.abort(), [])
  return {
    run: async (call) => {
      const controller = new AbortController()
      callRef.current = controller
      try {
        const answer = await call(controller.signal)
        return controller.signal.aborted ? { type: 'cancelled' } : { type: 'done', answer }
      } catch (error) {
        if (controller.signal.aborted) return { type: 'cancelled' }
        return { type: 'failed', error: error instanceof Error ? error.message : String(error) }
      }
    },
    cancel: () => callRef.current?.abort(),
  }
}
