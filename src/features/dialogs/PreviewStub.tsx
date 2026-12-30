import type { FurniturePreview } from './LookSection'

/** Stands for the 3D preview in the unit tests, where WebGL does not run. */
export const PreviewStub: FurniturePreview = ({ body }) => <div data-testid="preview">{`${body.look?.length} parts, ${body.size.join(' × ')}, ${body.color}`}</div>
