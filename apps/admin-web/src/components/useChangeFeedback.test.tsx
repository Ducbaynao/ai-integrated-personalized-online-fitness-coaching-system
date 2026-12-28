import { render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useReviewTable } from './useChangeFeedback.ts'

type Item = {id: string; status: string}
function Table({items}: {items: Item[]}) {
  const ref = useReviewTable('pending', items)
  return <div ref={ref}>
    <h1 tabIndex={-1}>Hồ sơ</h1>
    <table><tbody>{items.map(row => <tr key={row.id}>
      <td><button className="button-link">{row.id}</button></td>
    </tr>)}</tbody></table>
  </div>
}

afterEach(() => vi.unstubAllGlobals())

it('moves focus to the next review action and then to the heading when filtered rows disappear', () => {
  const items = ['a','b','c'].map(id => ({id,status:'PENDING'}))
  const view = render(<Table items={items}/>)
  screen.getByText('b').focus()
  view.rerender(<Table items={[items[0],items[2]]}/>)
  expect(document.activeElement).toBe(screen.getByText('c'))
  view.rerender(<Table items={[]}/>)
  expect(document.activeElement).toBe(screen.getByText('Hồ sơ'))
})

it('highlights only a changed status and respects reduced motion', () => {
  const items = ['a','b'].map(id => ({id,status:'PENDING'}))
  vi.stubGlobal('matchMedia', () => ({matches:true}))
  const view = render(<Table items={items}/>)
  const rows = screen.getAllByRole('row')
  const run = vi.fn()
  rows.forEach(row => Object.defineProperty(row, 'animate', {value:run}))
  view.rerender(<Table items={[...items]}/>)
  expect(run).not.toHaveBeenCalled()
  view.rerender(<Table items={[items[0],{id:'b',status:'APPROVED'}]}/>)
  expect(run).toHaveBeenCalledTimes(1)
  vi.stubGlobal('matchMedia', () => ({matches:false}))
  view.rerender(<Table items={items}/>)
  expect(run).toHaveBeenCalledTimes(1)
})
