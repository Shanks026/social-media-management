import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { HeaderBreadcrumbs } from '@/components/misc/HeaderBreadcrumbs'

// The header's breadcrumb put each separator (an <li>) inside its item (also
// an <li>), so React warned "<li> cannot be a descendant of <li>" on every
// page. Separators are siblings of the items now.

const crumbs = [
  { label: 'Clients', href: '/clients' },
  { label: 'Acme Coffee', href: '/clients/c1' },
  { label: 'Loyalty card launch' },
]

function renderCrumbs(breadcrumbs = crumbs) {
  return render(
    <MemoryRouter>
      <HeaderBreadcrumbs breadcrumbs={breadcrumbs} />
    </MemoryRouter>,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('HeaderBreadcrumbs', () => {
  it('never nests a list item inside another', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { container } = renderCrumbs()

    expect(container.querySelectorAll('li li')).toHaveLength(0)
    const list = container.querySelector('ol')
    for (const child of list.children) expect(child.tagName).toBe('LI')
    // 3 crumbs, 2 separators between them
    expect(list.children).toHaveLength(5)
    expect(list.querySelectorAll('[data-slot="breadcrumb-separator"]')).toHaveLength(2)
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/cannot be a descendant|validateDOMNesting/)
  })

  it('links every crumb but the last, which is the current page', () => {
    renderCrumbs()

    expect(screen.getByRole('link', { name: 'Clients' })).toHaveAttribute('href', '/clients')
    expect(screen.getByRole('link', { name: 'Acme Coffee' })).toHaveAttribute('href', '/clients/c1')
    const current = screen.getByText('Loyalty card launch')
    expect(current.closest('a')).toBeNull()
    expect(current).toHaveAttribute('aria-current', 'page')
  })

  it('renders one crumb with no separator, and nothing when there are none', () => {
    const { container, unmount } = renderCrumbs([{ label: 'Dashboard', href: '/dashboard' }])
    expect(container.querySelectorAll('[data-slot="breadcrumb-separator"]')).toHaveLength(0)
    expect(container.querySelector('a')).toBeNull()
    unmount()

    expect(renderCrumbs([]).container).toBeEmptyDOMElement()
  })
})
