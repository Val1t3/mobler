import { NEW_FURNITURE_DRAFT } from '@/domain/catalog'
import type { Look } from '@/domain/furniture-look'
import { formValues, knownLengths, outlineOf, toInput, type FormValues } from './furniture-form'

const look: Look = [{ type: 'ellipsoid', name: '', material: 'fabric', at: [0, 0, 0], size: [10, 10, 10] }]
const sofa: FormValues = { ...formValues(NEW_FURNITURE_DRAFT), shape: 'angle', width: 260, depth: 180, height: 85, seatDepth: 95, returnSide: 'left' }

describe('the corner sofa in the furniture form', () => {
  it('fits the hidden seat to the size while there is a look, and only then', () => {
    const small = { ...sofa, depth: 80 }
    expect(toInput(small, look)).toMatchObject({ seatDepth: 80, returnSide: 'left' })
    expect(toInput(small, null)).toMatchObject({ seatDepth: 95 })
    // The typed one comes back with the size.
    expect(toInput({ ...small, depth: 180 }, look)).toMatchObject({ seatDepth: 95 })
  })

  it('always tells Claude the outline, within the size, even with a seat depth that is not valid', () => {
    expect(outlineOf(sofa)).toEqual({ shape: 'angle', seatDepth: 95, returnSide: 'left' })
    expect(outlineOf({ ...sofa, depth: 80 })?.seatDepth).toBe(80)
    for (const seatDepth of [Number.NaN, 2]) expect(outlineOf({ ...sofa, seatDepth })?.shape).toBe('angle')
  })
})

describe('knownLengths', () => {
  it('keeps what was typed with the photos, then what was changed in the form', () => {
    const known = { width: 120, depth: Number.NaN, height: Number.NaN }
    const filled = { width: 120, depth: 60, height: 74 }
    expect(knownLengths(known, { ...filled, height: 80 }, filled)).toEqual({ width: 120, depth: Number.NaN, height: 80 })
  })
})
