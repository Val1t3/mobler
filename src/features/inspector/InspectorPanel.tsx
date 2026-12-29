import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { WithTooltip } from '@/components/WithTooltip'
import { cn } from '@/lib/utils'
import { useLayoutStore } from '@/store/layout-store'
import { selectRoom } from '@/store/selectors'
import { useUiStore } from '@/store/ui-store'
import { CornerInspector } from './CornerInspector'
import { FurnitureInspector } from './FurnitureInspector'
import { OpeningInspector } from './OpeningInspector'
import { RoomInspector } from './RoomInspector'
import { SideInspector } from './SideInspector'
import { WallInspector } from './WallInspector'

const BODY_ID = 'inspector-body'

/**
 * The properties panel: the selected piece of furniture, interior wall, window or door, side or corner of the
 * room, or the room when nothing is selected. It folds into a narrow strip (persisted in ui-store).
 */
export function InspectorPanel() {
  const selection = useUiStore((s) => s.selection)
  const roomId = useLayoutStore((s) => selectRoom(s).id)
  const collapsed = useUiStore((s) => s.collapsedPanels.inspector)
  const togglePanel = useUiStore((s) => s.togglePanel)
  const toggleLabel = collapsed ? 'Show the properties' : 'Hide the properties'

  return (
    <>
      <div className="mb-2 flex items-center gap-2.5">
        <WithTooltip tooltip={toggleLabel}>
          <Button
            variant="ghost"
            size="icon"
            className="flex-none rounded-full bg-card shadow-sm dark:bg-secondary"
            aria-expanded={!collapsed}
            aria-controls={BODY_ID}
            aria-label={toggleLabel}
            onClick={() => togglePanel('inspector')}
          >
            {/* Points to where the panel folds: the side of the page or, in one column, its own header. */}
            <ChevronRight
              aria-hidden="true"
              className={cn('transition-transform max-[1000px]:rotate-90', collapsed && 'rotate-180 max-[1000px]:-rotate-90')}
            />
          </Button>
        </WithTooltip>
        <h2 className={cn('text-[15px] text-muted-foreground', collapsed && 'min-[1001px]:sr-only')}>Properties</h2>
      </div>
      <div id={BODY_ID} hidden={collapsed}>
        {selection?.kind === 'furniture' ? (
          // Keyed by the instance: a new selection starts with fresh drafts and no error.
          <FurnitureInspector key={selection.id} instanceId={selection.id} />
        ) : selection?.kind === 'wall' ? (
          <WallInspector key={selection.id} wallId={selection.id} />
        ) : selection?.kind === 'opening' ? (
          <OpeningInspector key={selection.id} openingId={selection.id} />
        ) : selection?.kind === 'side' ? (
          <SideInspector key={`side-${selection.index}`} index={selection.index} />
        ) : selection?.kind === 'corner' ? (
          <CornerInspector index={selection.index} />
        ) : (
          <RoomInspector key={roomId} />
        )}
      </div>
    </>
  )
}
