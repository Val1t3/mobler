import { LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter } from '@/components/ui/dialog'

const STEPS = {
  analyzing: { title: 'Claude is looking at your photos…', note: 'It may take a few minutes. Your current room does not change until it is done.' },
  generating: { title: 'Claude is placing your furniture…', note: 'It may take a few minutes. Your current room does not change until it is done.' },
  detailing: { title: 'Claude is detailing your new furniture in 3D…', note: 'It may take a few minutes. If you skip this, the room is built at once and these pieces keep a simple shape.' },
  modeling: { title: 'Claude is modeling your furniture…', note: 'It usually takes less than a minute. Nothing changes in your rooms until you save.' },
} as const

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

interface GenerationProgressProps {
  step: keyof typeof STEPS
  /** What the current call is about, if the step has several calls. */
  progress?: string
  cancelLabel?: string
  onCancel: () => void
}

/** Shown while Claude works: what it is doing, for how long, and a way to stop it. */
export function GenerationProgress({ step, progress, cancelLabel = 'Cancel', onCancel }: GenerationProgressProps) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <>
      <div className="grid justify-items-center gap-3 py-6 text-center">
        <LoaderCircle aria-hidden className="size-9 animate-spin" />
        <div role="status">
          <p className="m-0 font-bold">{STEPS[step].title}</p>
          {progress && <p className="m-0 text-sm">{progress}</p>}
        </div>
        <p className="m-0 text-sm tabular-nums">
          <span className="sr-only">Elapsed time: </span>
          {clock(seconds)}
        </p>
        <DialogDescription className="text-[13px]">{STEPS[step].note}</DialogDescription>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onCancel}>
          {cancelLabel}
        </Button>
      </DialogFooter>
    </>
  )
}
