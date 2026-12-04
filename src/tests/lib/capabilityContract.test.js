import { describe, it, expect } from 'vitest'
import { resolveCapabilities } from '@/lib/permissions'

// #275 (ADR 0009): every Role capability holds in the database. The SQL
// capability contract (supabase/tests/capability_contract.test.sql) marks each
// capability it covers; this test fails when React grows a capability the
// contract doesn't mention, or the contract names one React no longer has.

const SQL = import.meta.glob('/supabase/tests/capability_contract.test.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})['/supabase/tests/capability_contract.test.sql']

function marked(kind) {
  const re = new RegExp(`^-- ${kind}: (\\w+)`, 'gm')
  return [...SQL.matchAll(re)].map((m) => m[1])
}

const covered = marked('capability')
const gaps = marked('known gap')
const outside = marked('outside sql')
const identifiers = marked('role identifier')

const capabilities = Object.keys(resolveCapabilities({ role: 'owner', permissions: {} }))

describe('the capability contract', () => {
  it('has a case, a known gap, an outside-SQL reason or a role identifier for every capability', () => {
    const accounted = new Set([...covered, ...gaps, ...outside, ...identifiers])
    expect(capabilities.filter((c) => !accounted.has(c))).toEqual([])
  })

  it('names no capability that React no longer has', () => {
    const all = [...covered, ...gaps, ...outside, ...identifiers]
    expect(all.filter((c) => !capabilities.includes(c))).toEqual([])
  })

  it('marks each capability once', () => {
    const all = [...covered, ...gaps, ...outside, ...identifiers]
    expect(all.filter((c, i) => all.indexOf(c) !== i)).toEqual([])
  })

  it('gives every known gap the ticket that closes it', () => {
    const lines = SQL.match(/^-- known gap: .*$/gm) ?? []
    expect(lines.filter((l) => !/\(#\d+\)\s*$/.test(l))).toEqual([])
  })
})
