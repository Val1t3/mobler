import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CornerToolbar } from './CornerToolbar'
import { SideToolbar } from './SideToolbar'

const placement = { anchor: { x: 300, y: 200 }, bounds: { width: 800, height: 600 } }

describe('toolbars of the outline', () => {
  it('adds a corner to a side', async () => {
    const onAddCorner = vi.fn()
    render(<SideToolbar {...placement} onAddCorner={onAddCorner} />)
    await userEvent.click(screen.getByRole('button', { name: 'Add a corner' }))
    expect(onAddCorner).toHaveBeenCalledOnce()
  })

  it('removes a corner', async () => {
    const onRemove = vi.fn()
    render(<CornerToolbar {...placement} onRemove={onRemove} />)
    await userEvent.click(screen.getByRole('button', { name: 'Remove corner' }))
    expect(onRemove).toHaveBeenCalledOnce()
  })
})
