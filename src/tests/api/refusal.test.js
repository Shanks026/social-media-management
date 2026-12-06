// #253 (ADR 0009): the database refuses with SQLSTATE P0001, a stable key as
// the message and readable text in the detail. readRefusal() is the one place
// the app turns that into what a Member sees.
import { describe, it, expect } from 'vitest'
import { readRefusal, errorMessage, asReadableError } from '@/api/refusal'

// The shape supabase-js gives for a PostgREST error.
const refused = (message, details = '') => ({ code: 'P0001', message, details, hint: null })

describe('readRefusal', () => {
  it('reads a Plan limit', () => {
    const r = readRefusal(refused('plan_limit:clients', "This Plan's limit is 8 Clients."))
    expect(r.key).toBe('plan_limit:clients')
    expect(r.detail).toBe("This Plan's limit is 8 Clients.")
    expect(r.message).toBe("You've reached your Plan's limit of Clients. Upgrade your Plan to add more.")
  })

  it.each([
    ['plan_limit:proposals', "You've reached your Plan's limit of active Proposals. Archive one or upgrade your Plan."],
    ['plan_limit:campaigns', "You've reached your Plan's limit of Campaigns. Archive one or upgrade your Plan."],
    ['plan_limit:seats', 'Every seat on your Plan is taken. Upgrade your Plan to add Members.'],
    ['plan_limit:storage', "This upload would pass your Plan's storage limit. Delete files or upgrade your Plan."],
    ['plan_locked', 'Your workspace is locked until its Plan is renewed. You can still view and export your data.'],
  ])('gives %s its own message', (key, message) => {
    expect(readRefusal(refused(key)).message).toBe(message)
  })

  it("uses the database's own text for plan_locked when it gives one (a public link)", () => {
    expect(readRefusal(refused('plan_locked', 'This link is temporarily unavailable.')).message).toBe(
      'This link is temporarily unavailable.',
    )
  })

  // #257: the Storage API hides the key ("database error, code: P0001", 500).
  // On an upload the only refusal is the storage limit (a Locked workspace
  // never reaches an upload screen).
  it('reads a refused upload from the Storage API as the storage limit', () => {
    const r = readRefusal({ name: 'StorageApiError', message: 'database error, code: P0001', status: 500, statusCode: '500' })
    expect(r.key).toBe('plan_limit:storage')
    expect(r.message).toBe("This upload would pass your Plan's storage limit. Delete files or upgrade your Plan.")
    expect(readRefusal({ name: 'StorageApiError', message: 'The resource already exists', statusCode: '409' })).toBeNull()
  })

  it('names the feature a Plan lacks', () => {
    expect(readRefusal(refused('plan_feature:reports')).message).toBe(
      "Your Plan doesn't include Reports. Upgrade your Plan to use it.",
    )
    expect(readRefusal(refused('plan_feature:documents_collections')).message).toBe(
      "Your Plan doesn't include document collections. Upgrade your Plan to use it.",
    )
  })

  it('shows the database\'s own text for a status move or a Role refusal', () => {
    const move = readRefusal(refused('invalid_transition', 'Cannot archive a deliverable that is PUBLISHED.'))
    expect(move.message).toBe('Cannot archive a deliverable that is PUBLISHED.')
    expect(readRefusal(refused('not_allowed', 'Only an Owner or Admin can do that.')).message).toBe(
      'Only an Owner or Admin can do that.',
    )
  })

  // #303: a Vocabulary value records still use is archived, not deleted.
  it('tells the Owner to archive a Vocabulary value that is in use', () => {
    const r = readRefusal(refused('vocabulary_value_in_use', 'Records still use "Apollo". Archive it instead.'))
    expect(r.key).toBe('vocabulary_value_in_use')
    expect(r.message).toBe('Records still use "Apollo". Archive it instead.')
    expect(readRefusal(refused('vocabulary_value_in_use')).message).toBe(
      'Records still use this value. Archive it instead.',
    )
  })

  // #305: a record may only hold a Key its workspace's Vocabulary offers.
  it('reads a Key the workspace’s Vocabulary does not offer', () => {
    const r = readRefusal(refused('invalid_vocabulary_value', 'This document category is archived. Pick another one.'))
    expect(r.key).toBe('invalid_vocabulary_value')
    expect(r.message).toBe('This document category is archived. Pick another one.')
    expect(readRefusal(refused('invalid_vocabulary_value')).message).toBe(
      "That choice isn't in this workspace's list. Pick another one.",
    )
  })

  it('reads a Custom field refusal (#320)', () => {
    const shape = readRefusal(refused('invalid_custom_field_value', 'Posts per month needs a number.'))
    expect(shape.key).toBe('invalid_custom_field_value')
    expect(shape.message).toBe('Posts per month needs a number.')
    expect(readRefusal(refused('invalid_custom_field_value')).message).toBe("That value doesn't fit this field.")
    const held = readRefusal(refused('custom_field_in_use', 'Records still hold "Old id". Archive it instead.'))
    expect(held.key).toBe('custom_field_in_use')
    expect(held.message).toBe('Records still hold "Old id". Archive it instead.')
    expect(readRefusal(refused('custom_field_in_use')).message).toBe('Records still hold values for this field. Archive it instead.')
  })

  it('falls back to a plain message when a key comes without text', () => {
    expect(readRefusal(refused('invalid_transition')).message).toBe("This can't change from its current status.")
    expect(readRefusal(refused('not_allowed')).message).toBe("You don't have permission to do that.")
    expect(readRefusal(refused('field_locked:items')).message).toBe("This field can't change at this status.")
  })

  it('is null for an error that is not a refusal', () => {
    expect(readRefusal({ code: '23505', message: 'duplicate key value' })).toBeNull()
    expect(readRefusal(new Error('Network down'))).toBeNull()
    expect(readRefusal(null)).toBeNull()
    expect(readRefusal(refused('Some old English message'))).toBeNull()
  })
})

describe('asReadableError', () => {
  it('turns a refusal into an Error whose message a toast can show, keeping the key', () => {
    const original = refused('invalid_transition', 'Cannot archive a deliverable that is PUBLISHED.')
    const e = asReadableError(original)
    expect(e).toBeInstanceOf(Error)
    expect(e.message).toBe('Cannot archive a deliverable that is PUBLISHED.')
    expect(e.key).toBe('invalid_transition')
    expect(e.detail).toBe('Cannot archive a deliverable that is PUBLISHED.')
    expect(e.cause).toBe(original)
  })

  it('leaves any other error as it is', () => {
    const other = new Error('Network down')
    expect(asReadableError(other)).toBe(other)
  })
})

describe('errorMessage', () => {
  it("is the refusal's message, else the error's own, else the fallback", () => {
    expect(errorMessage(refused('plan_limit:seats'))).toBe(
      'Every seat on your Plan is taken. Upgrade your Plan to add Members.',
    )
    expect(errorMessage(new Error('Network down'))).toBe('Network down')
    expect(errorMessage(undefined)).toBe('Something went wrong')
    expect(errorMessage({}, 'Could not save')).toBe('Could not save')
  })
})
