import { ToolbarButton } from './ToolbarButton'
import { ToolbarFrame, type ToolbarPlacement } from './ToolbarFrame'

/** The quick action on the selected corner of the room, floating under it on the plan. */
export function CornerToolbar({ anchor, bounds, onRemove }: ToolbarPlacement & { onRemove: () => void }) {
  return (
    <ToolbarFrame anchor={anchor} bounds={bounds} label="Corner actions">
      <ToolbarButton destructive tooltip="Make one wall of the two that meet here (Delete)" onClick={onRemove}>
        Remove corner
      </ToolbarButton>
    </ToolbarFrame>
  )
}
