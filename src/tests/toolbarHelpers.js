// The page toolbar (src/components/ui/toolbar, ui/filters, StatusSelect):
// status is a dropdown named "Status", and every secondary filter sits behind
// the one "Filter" button. These drive them the way a person would.
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { shimRadix } from './tasks/taskDialogHarness'

// Radix dropdowns need pointer capture and ResizeObserver, which jsdom lacks.
shimRadix()

/** Open the Filter popover (if it isn't open) so its dropdowns can be reached. */
export async function openFilters() {
  if (!screen.queryByRole('dialog')) {
    await userEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  }
}

/** The dropdown for a secondary filter, opening the Filter popover first. */
export async function filterControl(name) {
  await openFilters()
  return screen.findByRole('combobox', { name })
}

/** Choose `option` in the secondary filter `name`. */
export async function pickFilter(name, option) {
  await userEvent.click(await filterControl(name))
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

/** Open the Status dropdown and return its options' names. Leaves it open. */
export async function statusOptions() {
  await userEvent.click(screen.getByRole('combobox', { name: 'Status' }))
  const options = await screen.findAllByRole('option')
  // "All statuses" + "3" in separate spans reads "All statuses 3".
  return options.map((o) =>
    [...o.querySelectorAll('span')].filter((el) => el.children.length === 0)
      .map((el) => el.textContent.trim()).filter(Boolean).join(' '),
  )
}

/** Choose a status in the Status dropdown. */
export async function pickStatus(option) {
  await userEvent.click(screen.getByRole('combobox', { name: 'Status' }))
  await userEvent.click(await screen.findByRole('option', { name: option }))
}
