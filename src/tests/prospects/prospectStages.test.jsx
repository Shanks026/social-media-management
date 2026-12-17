import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// Spec #311: a Prospect's Stage is a Key of the workspace's prospect_stage
// Vocabulary, stored in prospects.stage. Screens show the workspace's Labels
// and colours; nothing in the browser hardcodes the Stage list.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ workspaceUserId: 'owner-1', user: { id: 'owner-1' } }) }))
vi.mock('@/lib/workspace', () => ({ resolveWorkspace: async () => ({ workspaceUserId: 'owner-1' }) }))

import { __stub as sb } from '@/lib/supabase'
import { fetchProspects, importProspects, updateProspect } from '@/api/prospects'
import EditProspectDialog from '@/components/prospects/EditProspectDialog'
import ProspectStageBadge from '@/components/prospects/ProspectStageBadge'

const stage = (key, label, position, anchor, extra = {}) => ({
  id: key, vocabulary: 'prospect_stage', key, label, color: 'blue', anchor, position,
  is_archived: false, is_system: false, confidential_by_default: false, ...extra,
})

const STAGES = [
  stage('new', 'Fresh lead', 0, 'open'),
  stage('qualified', 'Qualified', 1, 'open'),
  stage('follow_up', 'Follow-up', 2, 'open', { is_archived: true }),
  stage('proposal_sent', 'Proposal sent', 3, 'proposal', { is_system: true, color: 'indigo' }),
  stage('won', 'Signed', 4, 'won', { is_system: true, color: 'green' }),
  stage('lost', 'Lost', 5, 'lost', { is_system: true, color: 'red' }),
]

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  sb.answer('vocabulary_values', 'select', { data: STAGES, error: null })
})

function renderIn(ui) {
  const Wrapper = createWrapper()
  return render(<Wrapper>{ui}</Wrapper>)
}

describe('Prospect stages: the API', () => {
  it('moving a Prospect writes the Stage Key to stage', async () => {
    sb.answer('prospects', 'update', { data: { id: 'p1' }, error: null })
    await updateProspect({ id: 'p1', stage: 'qualified' })
    const [write] = sb.writes('prospects', 'update')
    expect(write.args[0]).toMatchObject({ stage: 'qualified' })
    expect(write.args[0]).not.toHaveProperty('status')
    // The database records the move in the Prospect's history (#314).
    expect(sb.writes('prospect_activities', 'insert')).toEqual([])
  })

  it('the list filters on the stage column by Key', async () => {
    sb.answer('prospects', 'select', { data: [], error: null })
    await fetchProspects('owner-1', { stage: 'qualified' })
    expect(sb.calls).toContainEqual({ table: 'prospects', method: 'eq', args: ['stage', 'qualified'] })
  })

  it('an import leaves the Stage to the database', async () => {
    sb.answer('prospects', 'insert', { data: [], error: null })
    await importProspects({ rows: [{ business_name: 'A' }], source: 'apollo' })
    const [row] = sb.writes('prospects', 'insert')[0].args[0]
    expect(row).not.toHaveProperty('stage')
    expect(row).not.toHaveProperty('status')
  })
})

describe('Prospect stages: on screen', () => {
  it("a badge shows the workspace's Label for the Stage", async () => {
    renderIn(<ProspectStageBadge stage="won" />)
    expect(await screen.findByText('Signed')).toBeInTheDocument()
  })

  it('an archived Stage still shows its Label', async () => {
    renderIn(<ProspectStageBadge stage="follow_up" />)
    expect(await screen.findByText('Follow-up')).toBeInTheDocument()
  })

  it("the Edit form offers the workspace's active Stages and keeps an archived one showing", async () => {
    renderIn(
      <EditProspectDialog
        open
        onOpenChange={() => {}}
        prospect={{ id: 'p1', business_name: 'Old lead', source: 'manual', stage: 'follow_up' }}
      />,
    )
    const picker = await screen.findByRole('combobox', { name: 'Stage' })
    await waitFor(() => expect(picker).toHaveTextContent('Follow-up'))
    await userEvent.click(picker)
    const options = within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Follow-up (archived)', 'Fresh lead', 'Qualified', 'Proposal sent', 'Signed', 'Lost'])
  })
})
