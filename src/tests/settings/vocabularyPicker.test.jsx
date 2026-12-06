import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #303 (spec #301): the one picker for a Vocabulary value. It offers the
// active values of one Vocabulary (or one Anchor of it) in the workspace's
// order, and keeps a record's current archived value showing.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ workspaceUserId: 'owner-1', user: { id: 'owner-1' } }) }))

import { __stub as sb } from '@/lib/supabase'
import VocabularyPicker from '@/components/VocabularyPicker'

const value = (key, label, extra = {}) => ({
  id: key, vocabulary: 'finance_category', key, label, color: null, anchor: 'income', position: 0,
  is_archived: false, is_system: false, confidential_by_default: false, ...extra,
})

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  sb.answer('vocabulary_values', 'select', {
    data: [
      value('retainer', 'Retainer', { position: 2 }),
      value('old_fee', 'Old fee', { position: 1, is_archived: true }),
      value('monthly_retainer', 'Monthly Retainer', { position: 0 }),
      value('ad_spend', 'Ad Spend', { anchor: 'expense', position: 3 }),
      value('other_income', 'Other', { position: 4, is_system: true }),
    ],
    error: null,
  })
})

function Harness({ initial = '', onChange = () => {} }) {
  const [v, setV] = useState(initial)
  return (
    <VocabularyPicker
      vocabulary="finance_category"
      anchor="income"
      value={v}
      onValueChange={(next) => {
        setV(next)
        onChange(next)
      }}
      aria-label="Category"
    />
  )
}

function renderPicker(props) {
  const Wrapper = createWrapper()
  return render(<Wrapper><Harness {...props} /></Wrapper>)
}

async function openOptions() {
  await userEvent.click(await screen.findByRole('combobox', { name: 'Category' }))
  return within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)
}

describe('VocabularyPicker', () => {
  it("offers one Anchor's active values in the workspace's order", async () => {
    renderPicker()
    expect(await openOptions()).toEqual(['Monthly Retainer', 'Retainer', 'Other'])
  })

  it('picks a value by its Key', async () => {
    const onChange = vi.fn()
    renderPicker({ onChange })
    await openOptions()
    await userEvent.click(screen.getByRole('option', { name: 'Retainer' }))
    expect(onChange).toHaveBeenCalledWith('retainer')
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Retainer')
  })

  it('offers "no value" first for an optional field, reported as empty', async () => {
    const onChange = vi.fn()
    const Wrapper = createWrapper()
    render(
      <Wrapper>
        <VocabularyPicker vocabulary="finance_category" anchor="income" value="retainer"
          onValueChange={onChange} noneLabel="Not specified" aria-label="Category" />
      </Wrapper>,
    )
    expect(await openOptions()).toEqual(['Not specified', 'Monthly Retainer', 'Retainer', 'Other'])
    await userEvent.click(screen.getByRole('option', { name: 'Not specified' }))
    expect(onChange).toHaveBeenCalledWith('')
  })

  it("shows a record's current archived value, marked archived", async () => {
    renderPicker({ initial: 'old_fee' })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Old fee'))
    expect(await openOptions()).toEqual(['Old fee (archived)', 'Monthly Retainer', 'Retainer', 'Other'])
  })
})
