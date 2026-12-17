import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #308 (spec #301): Prospect sources come from the workspace's
// prospect_source Vocabulary. Create, edit and import offer its active values
// in the workspace's order; badges and the overview show its Labels.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ workspaceUserId: 'owner-1', user: { id: 'owner-1' } }) }))
vi.mock('@/lib/workspace', () => ({ resolveWorkspace: async () => ({ workspaceUserId: 'owner-1' }) }))

import { __stub as sb } from '@/lib/supabase'
import { AddProspectDialog } from '@/components/prospects/AddProspectDialog'
import EditProspectDialog from '@/components/prospects/EditProspectDialog'
import { ImportProspectsDialog } from '@/components/prospects/ImportProspectsDialog'
import { ProspectSourceBadge } from '@/components/prospects/ProspectSourceBadge'

const source = (key, label, position, extra = {}) => ({
  id: key, vocabulary: 'prospect_source', key, label, color: null, anchor: null, position,
  is_archived: false, is_system: false, confidential_by_default: false, ...extra,
})

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  sb.answer('vocabulary_values', 'select', {
    data: [
      source('events', 'Events', 2),
      source('manual', 'Typed in', 0),
      source('linkedin', 'LinkedIn', 1, { is_archived: true }),
      source('referral', 'Word of mouth', 3),
    ],
    error: null,
  })
})

function renderIn(ui) {
  const Wrapper = createWrapper()
  return render(<Wrapper>{ui}</Wrapper>)
}

async function optionsOf(combobox) {
  await userEvent.click(combobox)
  return within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)
}

describe('Prospect sources', () => {
  it("the Add form offers the workspace's active sources and saves the picked Key", async () => {
    sb.answer('prospects', 'insert', { data: { id: 'p1' }, error: null })
    renderIn(<AddProspectDialog open onOpenChange={() => {}} />)

    const picker = await screen.findByRole('combobox', { name: 'Source' })
    await waitFor(() => expect(picker).toHaveTextContent('Typed in'))
    expect(await optionsOf(picker)).toEqual(['Typed in', 'Events', 'Word of mouth'])
    await userEvent.click(screen.getByRole('option', { name: 'Events' }))

    await userEvent.type(screen.getByPlaceholderText('Acme Studio'), 'Acme')
    await userEvent.click(screen.getByRole('button', { name: /add prospect/i }))
    await waitFor(() => expect(sb.writes('prospects', 'insert')).toHaveLength(1))
    expect(sb.writes('prospects', 'insert')[0].args[0]).toMatchObject({ business_name: 'Acme', source: 'events' })
  })

  it("the Edit form keeps a Prospect's archived source showing", async () => {
    renderIn(
      <EditProspectDialog
        open
        onOpenChange={() => {}}
        prospect={{ id: 'p1', business_name: 'Old lead', source: 'linkedin', status: 'NEW' }}
      />,
    )
    const picker = await screen.findByRole('combobox', { name: 'Source' })
    await waitFor(() => expect(picker).toHaveTextContent('LinkedIn'))
    expect(await optionsOf(picker)).toEqual(['LinkedIn (archived)', 'Typed in', 'Events', 'Word of mouth'])
  })

  it("the import offers the workspace's sources and imports with the picked Key", async () => {
    sb.answer('prospects', 'insert', { data: [{ id: 'p1' }], error: null })
    const { container } = renderIn(<ImportProspectsDialog open onOpenChange={() => {}} />)

    const file = new File(['Business Name,Email\nAcme,a@acme.test\n'], 'leads.csv', { type: 'text/csv' })
    await userEvent.upload(container.ownerDocument.querySelector('input[type="file"]'), file)

    const picker = await screen.findByRole('combobox', { name: /where did these leads come from/i })
    expect(await optionsOf(picker)).toEqual(['Typed in', 'Events', 'Word of mouth'])
    await userEvent.click(screen.getByRole('option', { name: 'Word of mouth' }))
    await userEvent.click(screen.getByRole('button', { name: /import/i }))

    await waitFor(() => expect(sb.writes('prospects', 'insert')).toHaveLength(1))
    expect(sb.writes('prospects', 'insert')[0].args[0]).toEqual([
      expect.objectContaining({ business_name: 'Acme', source: 'referral' }),
    ])
  })

  it("the source badge shows the workspace's Label, archived included", async () => {
    renderIn(
      <>
        <ProspectSourceBadge source="referral" />
        <ProspectSourceBadge source="linkedin" />
      </>,
    )
    expect(await screen.findByText('Word of mouth')).toBeInTheDocument()
    expect(screen.getByText('LinkedIn')).toBeInTheDocument()
  })
})
