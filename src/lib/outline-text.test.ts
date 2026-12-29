import { rectangleOutline } from '@/domain/room'
import { sideLabel, sideName } from './outline-text'

const outline = rectangleOutline(400, 300)

describe('texts of the outline', () => {
  it('writes the length of a side outside the room, vertical ones read from the bottom up', () => {
    expect(sideLabel(outline, 0, 8, 'metric')).toEqual({ text: '400 cm', x: 200, y: -20, rotation: 0 })
    expect(sideLabel(outline, 3, 8, 'metric')).toMatchObject({ text: '300 cm', x: -20, y: 150, rotation: -90 })
  })

  it('names a side by where it is, and by its rank when the room is not a rectangle', () => {
    expect(sideName(outline, 2)).toBe('the bottom wall')
    expect(sideName([[0, 0], [400, 0], [400, 200], [300, 300], [0, 300]], 3)).toBe('wall 4 of 5, on the bottom side')
  })
})
