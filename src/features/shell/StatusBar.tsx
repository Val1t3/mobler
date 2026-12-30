import { X } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { WithTooltip } from '@/components/WithTooltip'
import { Button } from '@/components/ui/button'
import { floorArea } from '@/domain/geometry/stats'
import { formatArea } from '@/lib/units'
import { cn } from '@/lib/utils'
import { useLayoutStore } from '@/store/layout-store'
import { selectConflictCount, selectFreeFloorArea, selectInstances, selectRoom } from '@/store/selectors'
import { useUiStore } from '@/store/ui-store'
import { useUnits } from '@/store/use-units'

/** How long a flash message stays in the status bar, in ms. */
const FLASH_DURATION = 5000

const WARNING_CLASS = 'bg-[color-mix(in_srgb,var(--destructive)_14%,var(--card))] text-danger [&_b]:text-danger'

const plural = (count: number, word: string) => (count === 1 ? word : `${word}s`)

function Counter({ warning = false, children }: { warning?: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'rounded-full bg-card/80 px-3 py-[3px] [&_b]:text-foreground [&_b]:tabular-nums',
        warning && WARNING_CLASS,
      )}
    >
      {children}
    </span>
  )
}

/** Counters of the layout under the stage, the latest flash message for a few seconds, and the notice until the user closes it. */
export function StatusBar() {
  const placed = useLayoutStore((s) => selectInstances(s).length)
  const conflicts = useLayoutStore(selectConflictCount)
  const walls = useLayoutStore((s) => selectRoom(s).walls.length)
  const windows = useLayoutStore((s) => selectRoom(s).openings.filter((o) => o.type === 'window').length)
  const doors = useLayoutStore((s) => selectRoom(s).openings.filter((o) => o.type === 'door').length)
  const free = useLayoutStore(selectFreeFloorArea)
  const area = useLayoutStore((s) => floorArea(selectRoom(s).outline))
  const units = useUnits()
  const flash = useUiStore((s) => s.flash)
  const notice = useUiStore((s) => s.notice)

  // The timer is outside React: clear the message once it has been shown long enough.
  useEffect(() => {
    if (!flash) return
    const timer = setTimeout(() => useUiStore.getState().clearFlash(flash.id), FLASH_DURATION)
    return () => clearTimeout(timer)
  }, [flash])

  return (
    <>
      {/* Apart from the flash message, so that neither is read out again when the other one changes. */}
      <span role="status" aria-label="Notice" className="contents">
        {notice && (
          <span className={cn('flex max-w-full items-center gap-1 rounded-2xl py-0.5 pr-1 pl-3', WARNING_CLASS)}>
            <span className="min-w-0 wrap-anywhere">{notice}</span>
            <WithTooltip tooltip="Close the message">
              <Button size="icon-xs" variant="ghost" className="shrink-0 rounded-full" aria-label="Close the message" onClick={() => useUiStore.getState().closeNotice()}>
                <X aria-hidden />
              </Button>
            </WithTooltip>
          </span>
        )}
      </span>
      <span role="status" aria-label="Last action" className="contents">
        {flash && <Counter warning>{flash.message}</Counter>}
      </span>
      <Counter>
        <b>{placed}</b> {plural(placed, 'piece')} placed
      </Counter>
      <Counter warning={conflicts > 0}>
        <b>{conflicts}</b> in conflict
      </Counter>
      {walls > 0 && (
        <Counter>
          <b>{walls}</b> interior {plural(walls, 'wall')}
        </Counter>
      )}
      {windows > 0 && (
        <Counter>
          <b>{windows}</b> {plural(windows, 'window')}
        </Counter>
      )}
      {doors > 0 && (
        <Counter>
          <b>{doors}</b> {plural(doors, 'door')}
        </Counter>
      )}
      <Counter>
        Free floor ≈ <b>{formatArea(free, units)}</b> of {formatArea(area, units)}
      </Counter>
    </>
  )
}
