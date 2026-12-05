import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { createWrapper } from '../test-utils'

// The real thread on the real API hooks: only Supabase and auth are replaced.
vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})

vi.mock('@/context/AuthContext', () => {
  const auth = {
    user: { id: 'u1', email: 'me@x.com', user_metadata: { full_name: 'Me Myself' } },
    workspaceUserId: 'owner-uid',
    userRole: 'member',
    userPermissions: null,
  }
  return { useAuth: () => auth }
})

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import { ChatThread } from '@/components/chat/ChatThread'
import { IMPORTANT_MENTION_CLASS } from '@/lib/mentions'

const TEAM = [
  { member_user_id: 'u2', full_name: 'Tanya Benedict', email: 't@x.com', system_role: 'member' },
  { member_user_id: 'u3', full_name: 'Ann', email: 'ann@x.com', system_role: 'member' },
  { member_user_id: 'u4', full_name: 'Ann Marie', email: 'am@x.com', system_role: 'member' },
]
const OWNER = { user_id: 'owner-uid', full_name: 'Olive Owner', email: 'olive@x.com' }
const TASK = { id: 'task-1', title: 'Fix banner', status: 'TODO', client_id: null, due_at: null }

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {}
})

beforeEach(() => {
  sb.reset()
  vi.clearAllMocks()
  sb.answer('rpc.get_team_members', { data: TEAM, error: null })
  sb.answer('rpc.get_my_workspace_owner', { data: [OWNER], error: null })
  sb.answer('auth.getUser', { data: { user: { id: 'u1' } }, error: null })
  sb.answer('agency_members', 'select', { data: [{ agency_user_id: 'owner-uid', is_active: true }], error: null })
  sb.answer('chat_messages', 'select', { data: [], error: null })
  sb.answer('chat_messages', 'insert', { data: { id: 'new' }, error: null })
  sb.answer('tasks', 'select', { data: [TASK], error: null })
})

function renderThread(props = {}) {
  const Wrapper = createWrapper()
  const tree = (extra) => (
    <MemoryRouter>
      <Wrapper>
        <ChatThread channelId="ch-team" channelType="workspace" {...props} {...extra} />
      </Wrapper>
    </MemoryRouter>
  )
  const view = render(tree())
  return { ...view, update: (extra) => view.rerender(tree(extra)) }
}

const box = () => screen.getByLabelText('Write a message')
const sendKey = () => fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true })
const inserts = () => sb.writes('chat_messages', 'insert').map((c) => c.args[0])
const option = (name) => screen.findByText(name, { selector: 'button span.truncate' })

// Type "@query" and pick the suggestion with exactly that name, once the roster has loaded.
async function mention(user, query, name) {
  await user.type(box(), `@${query}`)
  await user.pointer({ keys: '[MouseLeft]', target: await option(name) })
  await waitFor(() => expect(box().value).toContain(`@${name} `))
  await waitFor(() => expect(box()).toHaveFocus())
}

// Type "/" and attach the Task through the attach menu.
async function attachTask(user) {
  await user.type(box(), '/')
  await user.click(await screen.findByRole('button', { name: 'Attach task' }))
  await user.click(await screen.findByText('Fix banner'))
  await user.click(screen.getByRole('button', { name: 'Attach 1' }))
  await waitFor(() => expect(box().value).toContain('[[Fix banner]] '))
}

describe('ChatThread composer', () => {
  it('sends as the caller into the channel, then clears the draft', async () => {
    const user = userEvent.setup()
    renderThread()

    await user.type(box(), '  hello team  ')
    await user.click(screen.getByRole('button', { name: 'Send message' }))

    await waitFor(() => expect(box()).toHaveValue(''))
    expect(inserts()).toEqual([
      {
        workspace_id: 'owner-uid',
        channel_id: 'ch-team',
        author_user_id: 'u1',
        body: 'hello team',
        mentioned_uids: [],
        entity_references: [],
      },
    ])
  })

  it('sends once when Ctrl + Enter is repeated during a send', async () => {
    const user = userEvent.setup()
    let finish
    sb.answer('chat_messages', 'insert', () => new Promise((resolve) => { finish = resolve }))
    renderThread()

    await user.type(box(), 'only once')
    sendKey()
    sendKey()
    await waitFor(() => expect(finish).toBeDefined())
    sendKey()
    finish({ data: { id: 'new' }, error: null })

    await waitFor(() => expect(box()).toHaveValue(''))
    expect(inserts()).toHaveLength(1)
  })

  it('offers only the other person in a DM', async () => {
    const user = userEvent.setup()
    renderThread({ channelId: 'ch-dm', channelType: 'dm', otherUserId: 'u2' })

    await user.type(box(), '@')

    expect(await option('Tanya Benedict')).toBeInTheDocument()
    expect(screen.queryByText('Everyone')).not.toBeInTheDocument()
    expect(screen.queryByText('Important')).not.toBeInTheDocument()
    expect(screen.queryByText('Ann')).not.toBeInTheDocument()
  })

  it('offers @Everyone and @Important in the workspace channel, never the caller', async () => {
    const user = userEvent.setup()
    renderThread()

    await user.type(box(), '@')

    expect(await option('Everyone')).toBeInTheDocument()
    expect(screen.getByText('Important', { selector: 'button span.truncate' })).toBeInTheDocument()
    expect(screen.getByText('Olive Owner', { selector: 'button span.truncate' })).toBeInTheDocument()
    expect(screen.queryByText('Me Myself')).not.toBeInTheDocument()
  })

  it('sends every member id for @Important, shown as a red chip', async () => {
    const user = userEvent.setup()
    renderThread()

    await mention(user, 'Imp', 'Important')
    const chip = screen.getByRole('button', { name: 'Remove mention Important' }).parentElement
    expect(chip.className).toContain(IMPORTANT_MENTION_CLASS)
    await user.type(box(), 'read this')
    sendKey()

    await waitFor(() => expect(inserts()).toHaveLength(1))
    expect([...inserts()[0].mentioned_uids].sort()).toEqual(['owner-uid', 'u1', 'u2', 'u3', 'u4'])
  })

  it('mentions and removes "Ann" and "Ann Marie" independently', async () => {
    const user = userEvent.setup()
    renderThread()

    await mention(user, 'Ann', 'Ann Marie')
    await mention(user, 'Ann', 'Ann')
    await user.click(screen.getByRole('button', { name: 'Remove mention Ann' }))
    expect(box().value).toContain('@Ann Marie')
    sendKey()

    await waitFor(() => expect(inserts()).toHaveLength(1))
    expect(inserts()[0].mentioned_uids).toEqual(['u4'])
  })

  it('attaches a Task from "/" and sends the reference', async () => {
    const user = userEvent.setup()
    renderThread()

    await attachTask(user)
    expect(box().value).not.toContain('/')
    sendKey()

    await waitFor(() => expect(inserts()).toHaveLength(1))
    expect(inserts()[0].entity_references).toEqual([
      { type: 'task', id: 'task-1', title: 'Fix banner', client_id: null },
    ])
  })

  it('attaches from the attach menu', async () => {
    const user = userEvent.setup()
    renderThread()

    await user.click(screen.getByRole('button', { name: 'Attach a deliverable or task' }))
    await user.click(await screen.findByRole('button', { name: 'Attach task' }))
    await user.click(await screen.findByText('Fix banner'))
    await user.click(screen.getByRole('button', { name: 'Attach 1' }))

    await waitFor(() => expect(box().value).toContain('[[Fix banner]] '))
    expect(screen.getByRole('button', { name: 'Remove Fix banner' })).toBeInTheDocument()
  })

  it('sends only the references still in the text', async () => {
    const user = userEvent.setup()
    renderThread()

    await attachTask(user)
    await user.clear(box())
    await user.type(box(), 'never mind')
    sendKey()

    await waitFor(() => expect(inserts()).toHaveLength(1))
    expect(inserts()[0].entity_references).toEqual([])
  })

  it('starts a fresh, focused draft when the channel changes', async () => {
    const user = userEvent.setup()
    const { update } = renderThread()

    await user.type(box(), 'meant for the team')
    update({ channelId: 'ch-dm', channelType: 'dm', otherUserId: 'u2' })

    expect(box()).toHaveValue('')
    expect(box()).toHaveFocus()
  })
})

const message = (fields) => ({
  id: 'm1',
  channel_id: 'ch-team',
  author_user_id: 'u1',
  body: 'first draft',
  mentioned_uids: [],
  entity_references: [],
  chat_message_reactions: [],
  created_at: '2026-07-01T10:00:00Z',
  ...fields,
})
const threadReads = () => sb.calls.filter((c) => c.table === 'chat_messages' && c.method === 'select').length

describe('ChatThread rows', () => {
  it('saves an edit and refreshes the thread at once', async () => {
    const user = userEvent.setup()
    sb.answer('chat_messages', 'select', { data: [message()], error: null })
    renderThread()

    await user.click(await screen.findByRole('button', { name: 'Edit message' }))
    const editBox = screen.getByLabelText('Edit text')
    await user.clear(editBox)
    await user.type(editBox, 'second draft')
    const readsBefore = threadReads()
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByLabelText('Edit text')).not.toBeInTheDocument())
    expect(sb.writes('chat_messages', 'update')[0].args[0]).toMatchObject({ body: 'second draft' })
    await waitFor(() => expect(threadReads()).toBeGreaterThan(readsBefore))
  })

  it('lets a Member edit and delete only their own messages', async () => {
    sb.answer('chat_messages', 'select', {
      data: [message(), message({ id: 'm2', author_user_id: 'u2', body: 'from Tanya' })],
      error: null,
    })
    renderThread()

    await screen.findByText('from Tanya')
    expect(screen.getAllByRole('button', { name: 'Edit message' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Delete message' })).toHaveLength(1)
  })

  it('deletes a message after confirming', async () => {
    const user = userEvent.setup()
    sb.answer('chat_messages', 'select', { data: [message()], error: null })
    renderThread()

    await user.click(await screen.findByRole('button', { name: 'Delete message' }))
    expect(screen.getByText('This will remove the message from the conversation. This cannot be undone.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(sb.rpcs('soft_delete_chat_message')).toHaveLength(1))
  })
})
