import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { toast } from 'sonner'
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
    userRole: 'admin',
    userPermissions: null,
  }
  return { useAuth: () => auth }
})

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import { CommentThread } from '@/components/comments/CommentThread'
import { MENTION_TEXT_CLASS } from '@/lib/mentions'

const TEAM = [
  { member_user_id: 'u2', full_name: 'Tanya Benedict', email: 't@x.com', system_role: 'member' },
  { member_user_id: 'u3', full_name: 'Ann', email: 'ann@x.com', system_role: 'member' },
  { member_user_id: 'u4', full_name: 'Ann Marie', email: 'am@x.com', system_role: 'member' },
]
// The Owner has no member row of their own.
const OWNER = { user_id: 'owner-uid', full_name: 'Olive Owner', email: 'olive@x.com' }

const comment = (fields) => ({
  id: 'c1',
  author_user_id: 'u2',
  body: 'looks good to me',
  mentioned_uids: [],
  created_at: '2026-07-01T10:00:00Z',
  ...fields,
})

function answerThread(comments = []) {
  sb.answer('rpc.get_team_members', { data: TEAM, error: null })
  sb.answer('rpc.get_my_workspace_owner', { data: [OWNER], error: null })
  sb.answer('auth.getUser', { data: { user: { id: 'u1' } }, error: null })
  sb.answer('agency_members', 'select', { data: [{ agency_user_id: 'owner-uid', is_active: true }], error: null })
  sb.answer('comments', 'select', { data: comments, error: null })
  sb.answer('comments', 'insert', { data: { id: 'new' }, error: null })
}

function renderThread(props = {}) {
  const Wrapper = createWrapper()
  const tree = (extra) => (
    // CommentThread reads ?comment= from the URL to deep-link a comment.
    <MemoryRouter>
      <Wrapper>
        <CommentThread entityType="campaign" entityId="camp-1" {...props} {...extra} />
      </Wrapper>
    </MemoryRouter>
  )
  const view = render(tree())
  return { ...view, update: (extra) => view.rerender(tree(extra)) }
}

const box = () => screen.getByLabelText('Write a comment')
const sendKey = () => fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true })
const inserts = () => sb.writes('comments', 'insert').map((c) => c.args[0])

// Type "@query" and pick the suggestion with exactly that name, once the roster has loaded.
async function mention(user, query, name) {
  await user.type(box(), `@${query}`)
  const option = await screen.findByText(name, { selector: 'button span.truncate' })
  await user.pointer({ keys: '[MouseLeft]', target: option })
  await waitFor(() => expect(box().value).toContain(`@${name} `))
  await waitFor(() => expect(box()).toHaveFocus())
}

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {}
})

beforeEach(() => {
  sb.reset()
  vi.clearAllMocks()
  answerThread()
})

describe('CommentThread', () => {
  it('shows the empty state when there are no comments', async () => {
    renderThread()
    expect(await screen.findByText('No comments yet')).toBeInTheDocument()
  })

  it('renders a comment with its author name', async () => {
    answerThread([comment()])
    renderThread()
    expect(await screen.findByText('Tanya Benedict')).toBeInTheDocument()
    expect(screen.getByText('looks good to me')).toBeInTheDocument()
  })

  it('highlights an @mention resolved from mentioned_uids', async () => {
    answerThread([
      comment({ author_user_id: 'u1', body: 'hey @Tanya Benedict check this', mentioned_uids: ['u2'] }),
    ])
    renderThread()
    const token = await screen.findByText('@Tanya Benedict')
    expect(token.className).toContain(MENTION_TEXT_CLASS)
  })

  it('shows a tombstone for a soft-deleted comment', async () => {
    answerThread([comment({ body: 'gone', deleted_at: '2026-07-01T11:00:00Z' })])
    renderThread()
    expect(await screen.findByText('This comment was deleted.')).toBeInTheDocument()
    expect(screen.queryByText('gone')).not.toBeInTheDocument()
  })
})

describe('CommentThread composer', () => {
  it('posts a comment as the caller in the workspace, then clears the draft', async () => {
    const user = userEvent.setup()
    renderThread()

    await user.type(box(), '  my new comment  ')
    await user.click(screen.getByRole('button', { name: 'Post comment' }))

    await waitFor(() => expect(box()).toHaveValue(''))
    expect(inserts()).toEqual([
      {
        workspace_id: 'owner-uid',
        entity_type: 'campaign',
        entity_id: 'camp-1',
        author_user_id: 'u1',
        body: 'my new comment',
        mentioned_uids: [],
      },
    ])
  })

  it('posts once when Ctrl + Enter is repeated during a send', async () => {
    const user = userEvent.setup()
    let finish
    sb.answer('comments', 'insert', () => new Promise((resolve) => { finish = resolve }))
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

  it('keeps the draft and shows the error when a send fails', async () => {
    const user = userEvent.setup()
    sb.answer('comments', 'insert', { data: null, error: new Error('No connection') })
    renderThread()

    await user.type(box(), 'do not lose me')
    sendKey()

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No connection'))
    expect(box()).toHaveValue('do not lose me')
  })

  it('offers the Owner even without a member row, and never the caller', async () => {
    const user = userEvent.setup()
    renderThread()

    await user.type(box(), '@')

    expect(await screen.findByText('Olive Owner')).toBeInTheDocument()
    expect(screen.queryByText('Me Myself')).not.toBeInTheDocument()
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

  it('splits suggestions by access when told who has it', async () => {
    const user = userEvent.setup()
    renderThread({ entityType: 'task', mentionAccessIds: new Set(['u2']), composerPosition: 'top' })

    await user.type(box(), '@')

    expect(await screen.findByText('Has access')).toBeInTheDocument()
    expect(screen.getByText('Will be given access')).toBeInTheDocument()
    expect(screen.getByText(/adds them as a participant/)).toBeInTheDocument()
  })

  it.each([
    ['bottom', Node.DOCUMENT_POSITION_PRECEDING],
    ['top', Node.DOCUMENT_POSITION_FOLLOWING],
  ])('places the composer at the %s of the thread', (composerPosition, feedIs) => {
    renderThread({ composerPosition })
    const feed = screen.getByLabelText('Comments')
    expect(box().compareDocumentPosition(feed) & feedIs).toBeTruthy()
  })

  it('starts a fresh draft when the entity changes', async () => {
    const user = userEvent.setup()
    const { update } = renderThread()

    await user.type(box(), 'meant for camp-1')
    update({ entityId: 'camp-2' })

    expect(box()).toHaveValue('')
  })
})

describe('CommentThread rows', () => {
  it('lets an Admin delete any comment but edit only their own', async () => {
    answerThread([comment({ id: 'mine', author_user_id: 'u1', body: 'mine' }), comment()])
    renderThread()

    await screen.findByText('looks good to me')
    expect(screen.getAllByRole('button', { name: 'Edit comment' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Delete comment' })).toHaveLength(2)
  })

  it('saves an edit to their own comment', async () => {
    const user = userEvent.setup()
    answerThread([comment({ author_user_id: 'u1', body: 'typo here' })])
    renderThread()

    await user.click(await screen.findByRole('button', { name: 'Edit comment' }))
    const editBox = screen.getByLabelText('Edit text')
    await user.clear(editBox)
    await user.type(editBox, 'fixed it')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByLabelText('Edit text')).not.toBeInTheDocument())
    expect(sb.writes('comments', 'update')[0].args[0]).toMatchObject({ body: 'fixed it' })
  })

  it('deletes a comment after confirming', async () => {
    const user = userEvent.setup()
    answerThread([comment()])
    renderThread()

    await user.click(await screen.findByRole('button', { name: 'Delete comment' }))
    expect(screen.getByText('This will remove the comment from the thread. This cannot be undone.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(sb.rpcs('soft_delete_comment')).toHaveLength(1))
    expect(toast.success).toHaveBeenCalledWith('Comment deleted')
  })
})
