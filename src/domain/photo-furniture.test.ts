import { createModel } from './catalog'
import { FurnitureRequestSchema, describedFurniture, withLooks, type FurnitureAnswer, type FurnitureRequest } from './photo-furniture'

const seat = { type: 'block', name: 'seat', material: 'fabric', at: [0, 0, 20], size: [100, 50, 20], radius: 2, tilt: 0 } as const
const answer: FurnitureAnswer = {
  name: ' Bench ',
  category: 'seating',
  shape: 'box',
  color: '#aa8855',
  width: 100.04,
  depth: 50,
  height: 40,
  parts: [{ ...seat, at: [0, 0, 20], size: [100, 50, 20] }],
}
const estimated: Pick<FurnitureRequest, 'size' | 'outline'> = { size: [null, null, null], outline: null }

describe('describedFurniture', () => {
  it('takes the piece as Claude saw it, when nothing is known', () => {
    expect(describedFurniture(answer, estimated)).toEqual({
      name: 'Bench',
      category: 'seating',
      shape: 'box',
      size: [100, 50, 40],
      seatDepth: 25,
      returnSide: 'right',
      color: '#aa8855',
      look: [seat],
    })
  })

  it('imposes the known lengths and outline, whatever Claude answered', () => {
    const outline = { shape: 'angle', seatDepth: 90, returnSide: 'left' } as const
    expect(describedFurniture({ ...answer, returnSide: 'right', seatDepth: 20 }, { size: [260, null, 85], outline })).toMatchObject({
      size: [260, 50, 85],
      shape: 'angle',
      returnSide: 'left',
      // Within the size.
      seatDepth: 50,
    })
  })

  it('brings the estimates within the limits, and repairs the color', () => {
    expect(describedFurniture({ ...answer, width: 0, height: 5000, color: 'red' }, estimated)).toMatchObject({ size: [1, 50, 1000], color: '#8a8f96' })
  })

  it('leaves out the parts that cannot be shown, and gives up without any', () => {
    const flat = { type: 'bar', name: '', material: 'wood', from: [1, 1, 1], to: [1, 1, 1], thickness: 2, round: false } as const
    const bar: FurnitureAnswer['parts'][number] = { ...flat, from: [1, 1, 1], to: [1, 1, 1] }
    expect(describedFurniture({ ...answer, parts: [...answer.parts, bar] }, estimated)?.look).toHaveLength(1)
    expect(describedFurniture({ ...answer, parts: [bar] }, estimated)).toBeUndefined()
  })
})

describe('FurnitureRequestSchema', () => {
  const photo = { mediaType: 'image/jpeg', data: 'AAAA' }
  const request = { photos: [photo], subject: '', size: [100, null, 40], outline: null, correction: null }
  const correction = { look: [seat], color: '#aa8855', instruction: 'Thinner legs' }

  it('needs photos, or a look to correct', () => {
    expect(FurnitureRequestSchema.safeParse(request).success).toBe(true)
    expect(FurnitureRequestSchema.safeParse({ ...request, photos: [] }).success).toBe(false)
    expect(FurnitureRequestSchema.safeParse({ ...request, photos: [], correction }).success).toBe(true)
  })

  it.each([
    ['five photos', { photos: Array(5).fill(photo) }],
    ['a length out of range', { size: [0, null, 40] }],
    ['a correction without a request', { correction: { ...correction, instruction: '  ' } }],
    ['a correction of nothing', { correction: { ...correction, look: [] } }],
  ])('refuses %s', (_, patch) => {
    expect(FurnitureRequestSchema.safeParse({ ...request, ...patch }).success).toBe(false)
  })
})

describe('withLooks', () => {
  const { id: _, ...draft } = createModel({ name: 'Bench', category: 'seating', size: [100, 50, 40], color: '#aa8855' })
  const models = ['a', 'b', 'c'].map((id) => ({ ...draft, id }))
  const parts = answer.parts

  it('details the pieces Claude answered, and leaves the others alone', () => {
    const pieces = [{ id: 'a', color: '#112233', parts }, { id: 'b', color: '#112233', parts: [] }, { id: 'ghost', color: '#112233', parts }]
    expect(withLooks(models, { pieces })).toEqual([{ ...models[0], color: '#112233', look: [seat] }, models[1], models[2]])
  })

  it('keeps the color of the piece when the new one cannot be read', () => {
    expect(withLooks(models, { pieces: [{ id: 'a', color: 'red', parts }] })[0].color).toBe('#aa8855')
  })
})
