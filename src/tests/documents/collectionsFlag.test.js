import { describe, it, expect, vi, beforeEach } from 'vitest'

// #259 (ADR 0009): without the Plan's documents_collections feature the
// database refuses creating a collection or putting a document in one; the
// caller gets a sentence it can show.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/lib/workspace', () => ({
  resolveWorkspace: () => Promise.resolve({ workspaceUserId: 'ws-1' }),
}))

import { __stub as sb } from '@/lib/supabase'
import { createCollection, moveDocumentToCollection } from '@/api/documents'

const REFUSED = { code: 'P0001', message: 'plan_feature:documents_collections', details: '' }
const SENTENCE = "Your Plan doesn't include document collections. Upgrade your Plan to use it."

beforeEach(() => sb.reset())

describe('collections without the Plan feature', () => {
  it('createCollection passes the refusal on as a sentence', async () => {
    sb.answer('document_collections', 'insert', { data: null, error: REFUSED })
    await expect(createCollection({ clientId: 'c1', name: 'Contracts' })).rejects.toMatchObject({
      key: 'plan_feature:documents_collections',
      message: SENTENCE,
    })
  })

  it('moveDocumentToCollection passes the refusal on as a sentence', async () => {
    sb.answer('client_documents', 'update', { data: null, error: REFUSED })
    await expect(moveDocumentToCollection('d1', 'col-1')).rejects.toMatchObject({ message: SENTENCE })
  })
})
