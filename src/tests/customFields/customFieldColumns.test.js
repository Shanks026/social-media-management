import { describe, it, expect } from 'vitest'
import { columnStorageKey, readColumnChoice, writeColumnChoice } from '@/lib/customFieldColumns'

// #323 (spec #317): which Custom field columns a table shows is remembered in
// the browser for each person, workspace and record type, and only active
// fields of that record type count.

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    dump: () => Object.fromEntries(data),
  }
}

const FIELDS = [
  { key: 'contract_value', is_archived: false },
  { key: 'renewal_date', is_archived: false },
  { key: 'old_id', is_archived: true },
]

describe('column choices', () => {
  it('keys the choice by person, workspace and record type', () => {
    expect(columnStorageKey({ userId: 'u1', workspaceId: 'w1', recordType: 'client' }))
      .toBe('tercero.customFieldColumns.w1.u1.client')
    expect(columnStorageKey({ userId: 'u2', workspaceId: 'w1', recordType: 'client' }))
      .not.toBe(columnStorageKey({ userId: 'u1', workspaceId: 'w1', recordType: 'client' }))
  })

  it('shows no Custom field columns until the person picks some', () => {
    expect(readColumnChoice(memoryStorage(), 'k', FIELDS)).toEqual([])
  })

  it('remembers the picked columns in order', () => {
    const storage = memoryStorage()
    writeColumnChoice(storage, 'k', ['renewal_date', 'contract_value'])
    expect(readColumnChoice(storage, 'k', FIELDS)).toEqual(['renewal_date', 'contract_value'])
  })

  it('drops archived or unknown fields from a remembered choice', () => {
    const storage = memoryStorage()
    writeColumnChoice(storage, 'k', ['old_id', 'gone', 'contract_value'])
    expect(readColumnChoice(storage, 'k', FIELDS)).toEqual(['contract_value'])
  })

  it('reads a broken entry as no choice', () => {
    const storage = memoryStorage()
    storage.setItem('k', '{not json')
    expect(readColumnChoice(storage, 'k', FIELDS)).toEqual([])
  })

  it('works without storage (private browsing)', () => {
    expect(readColumnChoice(null, 'k', FIELDS)).toEqual([])
    expect(() => writeColumnChoice(null, 'k', ['contract_value'])).not.toThrow()
  })
})
