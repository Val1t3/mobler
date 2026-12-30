import { LookSchema, PartSchema } from './furniture-look'

const block = { type: 'block', material: 'wood', at: [0, 0, 0], size: [10, 20, 30] }
const bar = { type: 'bar', material: 'metal', from: [0, 0, 0], to: [0, 0, 40], thickness: 3 }

describe('PartSchema', () => {
  it('applies the defaults, and leaves the color to the model', () => {
    expect(PartSchema.parse(block)).toEqual({ ...block, name: '', radius: 0, tilt: 0 })
    expect(PartSchema.parse(bar)).toEqual({ ...bar, name: '', round: false })
    expect(PartSchema.parse({ ...block, type: 'cylinder' })).toEqual({ ...block, type: 'cylinder', name: '', axis: 'z', taper: 1 })
  })

  it.each([
    ['an unknown type', { ...block, type: 'pyramid' }],
    ['an unknown material', { ...block, material: 'stone' }],
    ['a named color', { ...block, color: 'red' }],
    ['a flat part', { ...block, size: [10, 0, 30] }],
    ['a corner with two values', { ...block, at: [0, 0] }],
    ['a bar without length', { ...bar, to: [0, 0, 0] }],
  ])('rejects %s', (_, part) => {
    expect(PartSchema.safeParse(part).success).toBe(false)
  })
})

describe('LookSchema', () => {
  it('takes 1 to 40 parts', () => {
    expect(LookSchema.safeParse([]).success).toBe(false)
    expect(LookSchema.safeParse(Array(40).fill(block)).success).toBe(true)
    expect(LookSchema.safeParse(Array(41).fill(block)).success).toBe(false)
  })
})
