// #282: the invoice form's editableFields() mirrors the database rule.
// invoice_editable_fields(status) in supabase/migrations is what the
// enforce_invoice_field_locks trigger reads; this fails when the two lists
// drift. No database needed: the migrations build production and db reset.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { STATUSES, editableFields } from '@/lib/domain/invoiceStatus'

const MIGRATIONS_DIR = resolve('supabase/migrations')
const sql = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(resolve(MIGRATIONS_DIR, f), 'utf8'))
  .join('\n')

/** The body of the last definition of invoice_editable_fields. */
function latestDefinition() {
  const defs = [...sql.matchAll(/FUNCTION public\.invoice_editable_fields\(p_status text\)[\s\S]*?\$function\$([\s\S]*?)\$function\$/g)]
  if (defs.length === 0) throw new Error('invoice_editable_fields is not defined in the migrations')
  return defs.at(-1)[1]
}

/** What the SQL CASE returns for a status. */
function sqlFields(status) {
  const body = latestDefinition()
  for (const [, cond, list] of body.matchAll(/WHEN\s+(p_status\s*(?:=\s*'[A-Z_]+'|IN\s*\([^)]*\)))\s+THEN\s+ARRAY\[([^\]]*)\]/g)) {
    const statuses = [...cond.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1])
    if (statuses.includes(status)) return [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()
  }
  return [] // the ELSE branch: nothing editable
}

const snake = (s) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

describe('invoice field locks', () => {
  it.each(STATUSES)('editableFields(%s) matches the database', (status) => {
    expect([...editableFields(status)].map(snake).sort()).toEqual(sqlFields(status))
  })
})
