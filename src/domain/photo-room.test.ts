import { z } from 'zod'
import { createModel } from './catalog'
import type { Point } from './geometry/math'
import { DimensionSchema, GenerateRequestSchema, GeneratedRoomSchema, PhotoAnalysisSchema, dimensionLimits, estimatedOutline, furnitureItems, measurementError, measurementFields, ownedFurniture, proposedMatches, type PhotoAnalysis } from './photo-room'
import { rectangleOutline } from './room'

const item = (key: string, kind: 'furniture' | 'window' | 'door') => ({ key, kind, name: key, description: '', location: '' })

const analysis: PhotoAnalysis = {
  orientation: 'The window is on the top wall.',
  shape: { corners: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }], explanation: 'A plain rectangle.' },
  items: [item('desk', 'furniture'), item('window', 'window'), item('door', 'door')],
  measurements: [
    { itemKey: 'desk', dimension: 'width', hint: 'Along the wall' },
    { itemKey: 'desk', dimension: 'width', hint: 'Again' },
    { itemKey: 'window', dimension: 'sill', hint: 'From the floor' },
    { itemKey: 'window', dimension: 'depth', hint: 'A window has no depth' },
    { itemKey: 'door', dimension: 'sill', hint: 'A door has no sill' },
    { itemKey: 'ghost', dimension: 'width', hint: 'Unknown item' },
  ],
}

describe('estimatedOutline', () => {
  const size = { length: 400, width: 300 }
  const estimate = (corners: Point[]) => estimatedOutline({ corners: corners.map(([x, y]) => ({ x, y })), explanation: '' }, size)
  const lShape: Point[] = [[0, 0], [200, 0], [200, 150], [400, 150], [400, 300], [0, 300]]

  it('keeps the shape Claude saw', () => {
    expect(estimate(rectangleOutline(400, 300))).toEqual(rectangleOutline(400, 300))
    expect(estimate(lShape)).toEqual(lShape)
  })

  it('stretches it to the dimensions of the user, from 0,0', () => {
    expect(estimate(lShape.map(([x, y]): Point => [x / 2 + 30, y + 10]))).toEqual(lShape)
    expect(estimate([[5, 5], [380, 5], [380, 290], [5, 290]])).toEqual(rectangleOutline(400, 300))
  })

  it('puts right a list of corners that goes the other way, repeats one or has one in the middle of a wall', () => {
    expect(estimate(rectangleOutline(400, 300).toReversed())).toEqual(rectangleOutline(400, 300))
    expect(estimate([[0, 0], [0, 0], [200, 0], [400, 0], [400, 300], [0, 300], [0, 0]])).toEqual(rectangleOutline(400, 300))
  })

  it.each<[string, Point[]]>([
    ['nothing', []],
    ['a line', [[0, 0], [100, 0], [200, 0]]],
    ['walls that cross', [[0, 0], [400, 300], [400, 0], [0, 300]]],
  ])('gives up on %s', (_, corners) => {
    expect(estimate(corners)).toBeUndefined()
  })
})

describe('photo room', () => {
  it('asks only for the measurements that make sense, once each', () => {
    expect(measurementFields(analysis).map((f) => [f.id, f.hint])).toEqual([
      ['desk:width', 'Along the wall'],
      ['window:sill', 'From the floor'],
    ])
  })

  it('limits each dimension according to the kind of item', () => {
    expect(dimensionLimits('furniture', 'depth')).toEqual({ min: 1, max: 1000 })
    expect(dimensionLimits('window', 'width')).toEqual({ min: 20, max: 1000 })
    expect(dimensionLimits('door', 'sill')).toBeUndefined()
  })

  it('refuses a measurement out of its limits, or that is not a number', () => {
    const [width, sill] = measurementFields(analysis)
    expect(measurementError(width, 120)).toBeUndefined()
    expect(measurementError(sill, 0)).toBeUndefined()
    expect(measurementError(width, Number.NaN)).toBe('desk: the width must be between {{range 1 1000}}.')
    expect(measurementError(sill, 700)).toBe('window: the sill height must be between {{range 0 600}}.')
  })

  it('lets every measurement the form accepts through to the relay', () => {
    const mins = (['furniture', 'window', 'door'] as const).flatMap((kind) => DimensionSchema.options.flatMap((d) => dimensionLimits(kind, d)?.min ?? []))
    expect(mins).toContain(0)
    for (const value of mins) {
      const request = {
        room: { length: 400, width: 300, height: 250 },
        photos: [{ mediaType: 'image/jpeg', data: 'AAAA' }],
        outline: rectangleOutline(400, 300),
        analysis,
        measurements: [{ itemKey: 'window', dimension: 'sill', value }],
        owned: [],
      }
      expect(GenerateRequestSchema.safeParse(request).success).toBe(true)
    }
  })

  it('keeps the matches Claude proposed only for the furniture, and for the pieces of the catalog', () => {
    const [sofa, table] = [createModel({ name: 'Sofa', category: 'seating', size: [210, 92, 80] }), createModel({ name: 'Table', category: 'table', size: [180, 90, 75] })]
    const items: PhotoAnalysis['items'] = [
      { ...item('sofa', 'furniture'), catalogId: sofa.id },
      { ...item('sofa', 'furniture'), catalogId: table.id },
      { ...item('table', 'furniture'), catalogId: 'ghost' },
      item('lamp', 'furniture'),
      { ...item('window', 'window'), catalogId: table.id },
    ]
    const matches = proposedMatches({ ...analysis, items }, [sofa, table])
    expect([...matches]).toEqual([['sofa', sofa.id]])
    expect(furnitureItems({ ...analysis, items }).map((i) => i.key)).toEqual(['sofa', 'table', 'lamp'])
    // Deleted from the catalog in the meantime.
    expect(ownedFurniture(matches, [table]).size).toBe(0)
  })

  it('describes the answers of Claude as JSON schemas', () => {
    expect(() => z.toJSONSchema(PhotoAnalysisSchema)).not.toThrow()
    expect(() => z.toJSONSchema(GeneratedRoomSchema)).not.toThrow()
  })
})
