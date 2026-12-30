const PREFIX = 'handle:corner:'

/** Konva name of the handle of a corner of the room, by its rank in the outline. */
export const cornerHandleName = (corner: number): string => PREFIX + corner

/** Rank of the corner that a Konva name stands for, if it is the name of a corner handle. */
export const cornerOfHandle = (name: string): number | undefined => (name.startsWith(PREFIX) ? Number(name.slice(PREFIX.length)) : undefined)
