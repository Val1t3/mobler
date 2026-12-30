import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useUiStore } from '@/store/ui-store'
import { WithTooltip } from './WithTooltip'

const onClick = vi.fn()

function renderButton() {
  render(
    <WithTooltip tooltip="Undo (Ctrl+Z)">
      <button type="button" aria-label="Undo" onClick={onClick} />
    </WithTooltip>,
  )
  return screen.getByRole('button', { name: 'Undo' })
}

describe('WithTooltip', () => {
  it('describes the button on keyboard focus, without renaming it', async () => {
    const button = renderButton()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    await userEvent.tab()
    expect(button).toHaveFocus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Undo (Ctrl+Z)')
    expect(button).toHaveAccessibleName('Undo')
    expect(button).toHaveAccessibleDescription('Undo (Ctrl+Z)')
  })

  it('shows after the pointer has rested on the button', async () => {
    await userEvent.hover(renderButton())
    expect(await screen.findByRole('tooltip')).toBeInTheDocument()
  })

  it('goes away at once while a piece is dragged from the catalog, and leaves Escape to the page', async () => {
    renderButton()
    await userEvent.tab()
    await screen.findByRole('tooltip')
    act(() => useUiStore.getState().startCatalogDrag({ template: 0 }))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true)
    act(() => useUiStore.getState().endCatalogDrag())
  })

  it('stays closed on a click, which still reaches the button', async () => {
    await userEvent.click(renderButton())
    expect(onClick).toHaveBeenCalledOnce()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })
})
