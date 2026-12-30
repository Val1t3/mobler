import { ToolbarButton } from './ToolbarButton'
import { ToolbarFrame, type ToolbarPlacement } from './ToolbarFrame'

/** The quick action on the selected side of the room, floating under it on the plan. */
export function SideToolbar({ anchor, bounds, onAddCorner }: ToolbarPlacement & { onAddCorner: () => void }) {
  return (
    <ToolbarFrame anchor={anchor} bounds={bounds} label="Room wall actions">
      <ToolbarButton tooltip="Split this wall in two, with a corner in its middle" onClick={onAddCorner}>
        Add a corner
      </ToolbarButton>
    </ToolbarFrame>
  )
}
