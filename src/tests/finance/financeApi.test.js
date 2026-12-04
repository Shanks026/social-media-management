import { describe, it, expect, vi, beforeEach } from 'vitest'

// #155: invoices, expenses and transactions follow ADR 0007.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/lib/workspace', () => ({
  resolveWorkspace: () => Promise.resolve({ workspaceUserId: 'ws-1' }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ workspaceUserId: 'ws-1' }) }))

import { __stub as sb } from '@/lib/supabase'
import { renderMutation } from '@/tests/api/mutationHarness'
import {
  invoiceKeys,
  recurringInvoiceKeys,
  createInvoice,
  updateInvoice,
  fetchInvoiceItems,
  useUpdateInvoice,
  useCreateInvoice,
  createRecurringInvoice,
} from '@/api/invoices'
import { expenseKeys, updateExpense, createExpense, useUpdateExpense } from '@/api/expenses'
import { transactionKeys, createTransaction } from '@/api/transactions'
import { campaignKeys } from '@/api/campaigns'
import { clientKeys } from '@/api/clients'
import { subscriptionKeys } from '@/api/useSubscription'

beforeEach(() => sb.reset())

describe('finance key factories', () => {
  it('scope list keys by workspace under one root per domain', () => {
    expect(invoiceKeys.list('ws-1', { status: 'PAID' })).toEqual(['invoices', 'list', 'ws-1', { status: 'PAID' }])
    expect(invoiceKeys.list('ws-1')).not.toEqual(invoiceKeys.list('ws-2'))
    expect(invoiceKeys.nextNumber('ws-1')[0]).toBe('invoices')
    expect(recurringInvoiceKeys.list('ws-1')[2]).toBe('ws-1')
    expect(expenseKeys.burnRate('ws-1')).toEqual(['expenses', 'burn-rate', 'ws-1'])
    expect(transactionKeys.overview('ws-1')).toEqual(['transactions', 'overview', 'ws-1'])
    // campaign transactions sit under the transactions root, so every money
    // change refreshes them
    expect(transactionKeys.byCampaign('c1').slice(0, 1)).toEqual(transactionKeys.all)
  })
})

describe('invoice plain functions', () => {
  // The number is taken and the invoice and its items are inserted in one
  // database call, so two people creating invoices at once never get the same
  // number, and a failed insert never leaves the counter half-advanced.
  it('createInvoice creates it through the create_invoice function, in one call', async () => {
    sb.answer('rpc.create_invoice', { data: { id: 'i1', invoice_number: 'INV-2026-007' }, error: null })
    const created = await createInvoice({
      invoice: { client_id: 'c1', due_date: '2026-12-01', notes: 'n' },
      items: [{ description: 'Retainer', quantity: 2, unit_price: 50, transaction_id: 't1' }],
    })
    expect(created).toEqual({ id: 'i1', invoice_number: 'INV-2026-007' })
    const [call] = sb.rpcs('create_invoice')
    expect(call.args.p_invoice).toMatchObject({ client_id: 'c1', due_date: '2026-12-01', notes: 'n' })
    expect(call.args.p_invoice).not.toHaveProperty('user_id')
    expect(call.args.p_invoice).not.toHaveProperty('invoice_number')
    expect(call.args.p_items).toEqual([
      { description: 'Retainer', quantity: 2, unit_price: 50, transaction_id: 't1' },
    ])
    // nothing is read or written around it
    expect(sb.writes('invoices', 'insert')).toEqual([])
    expect(sb.writes('invoice_items', 'insert')).toEqual([])
    expect(sb.writes('agency_usage', 'update')).toEqual([])
  })

  it("createInvoice throws the function's error", async () => {
    const failure = { message: 'duplicate key' }
    sb.answer('rpc.create_invoice', { data: null, error: failure })
    await expect(createInvoice({ invoice: { client_id: 'c1' }, items: [] })).rejects.toBe(failure)
  })

  it('marking an invoice PAID records the income transaction', async () => {
    sb.answer('invoices', 'update', {
      data: { id: 'i1', client_id: 'c1', total: 300, invoice_number: 'INV-2026-001', client: { name: 'Acme' } },
      error: null,
    })
    await updateInvoice({ id: 'i1', updates: { status: 'PAID' } })
    const [tx] = sb.writes('transactions', 'insert')[0].args
    expect(tx).toMatchObject({ user_id: 'ws-1', invoice_id: 'i1', type: 'INCOME', amount: 300, status: 'PAID' })
    expect(sb.writes('transactions', 'delete')).toEqual([])
  })

  it('moving an invoice off PAID removes its transaction, and says so when that fails', async () => {
    sb.answer('invoices', 'update', { data: { id: 'i1' }, error: null })
    await updateInvoice({ id: 'i1', updates: { status: 'SENT' } })
    expect(sb.writes('transactions', 'delete')).toHaveLength(1)

    sb.answer('transactions', 'delete', { data: null, error: new Error('denied') })
    await expect(updateInvoice({ id: 'i1', updates: { status: 'VOID' } })).rejects.toThrow('denied')
  })

  it('fetchInvoiceItems reads one invoice\'s items and throws on error', async () => {
    sb.answer('invoice_items', 'select', { data: [{ id: 'li1' }], error: null })
    expect(await fetchInvoiceItems('i1')).toEqual([{ id: 'li1' }])
    expect(sb.filters('invoice_items')).toContainEqual(['invoice_id', 'i1'])

    sb.answer('invoice_items', 'select', { data: null, error: new Error('nope') })
    await expect(fetchInvoiceItems('i1')).rejects.toThrow('nope')
  })
})

describe('expense and transaction plain functions', () => {
  it('createExpense maps "myself" to no client', async () => {
    await createExpense({ name: 'Figma', cost: '12.5', assigned_client_id: 'myself' })
    expect(sb.writes('expenses', 'insert')[0].args[0]).toMatchObject({
      user_id: 'ws-1', cost: 12.5, assigned_client_id: null,
    })
  })

  it('updateExpense leaves an absent client assignment alone', async () => {
    await updateExpense({ id: 'e1', updates: { name: 'Renamed' } })
    expect(sb.writes('expenses', 'update')[0].args[0]).toEqual({ name: 'Renamed' })
  })

  it('createTransaction maps the form sentinels to nulls', async () => {
    await createTransaction({ type: 'EXPENSE', amount: '40', client_id: 'agency', campaign_id: 'none' })
    expect(sb.writes('transactions', 'insert')[0].args[0]).toMatchObject({
      user_id: 'ws-1', amount: 40, client_id: null, campaign_id: null, status: 'PAID',
    })
  })
})

// #258: without the Plan feature the database refuses; the caller gets a sentence.
describe('Plan features on recurring finance', () => {
  const refused = (flag) => ({ code: 'P0001', message: 'plan_feature:' + flag, details: '' })

  it('createExpense passes the finance_subscriptions refusal on as a sentence', async () => {
    sb.answer('expenses', 'insert', { data: null, error: refused('finance_subscriptions') })
    await expect(createExpense({ name: 'Figma', cost: '12' })).rejects.toMatchObject({
      key: 'plan_feature:finance_subscriptions',
      message: "Your Plan doesn't include Recurring expenses. Upgrade your Plan to use it.",
    })
  })

  it('createRecurringInvoice passes the finance_recurring_invoices refusal on as a sentence', async () => {
    sb.answer('recurring_invoices', 'insert', { data: null, error: refused('finance_recurring_invoices') })
    await expect(createRecurringInvoice({ amount: 100 })).rejects.toMatchObject({
      key: 'plan_feature:finance_recurring_invoices',
      message: "Your Plan doesn't include Recurring invoices. Upgrade your Plan to use it.",
    })
  })
})

describe('finance hooks own their invalidation', () => {
  it('changing an invoice refreshes invoices, the ledger, campaigns and clients', async () => {
    sb.answer('invoices', 'update', { data: { id: 'i1', client_id: 'c1' }, error: null })
    const { result, invalidated } = renderMutation(useUpdateInvoice)
    await result.current.mutateAsync({ id: 'i1', updates: { status: 'SENT' } })
    expect(invalidated()).toEqual(
      expect.arrayContaining([invoiceKeys.all, transactionKeys.all, campaignKeys.all, clientKeys.all]),
    )
  })

  it('creating an invoice also refreshes the subscription row (its number counter)', async () => {
    sb.answer('rpc.create_invoice', { data: { id: 'i1' }, error: null })
    const { result, invalidated } = renderMutation(useCreateInvoice)
    await result.current.mutateAsync({ invoice: { client_id: 'c1' }, items: [] })
    expect(invalidated()).toContainEqual(subscriptionKeys.all)
  })

  it('changing an expense refreshes expenses and the overview\'s monthly burn', async () => {
    const { result, invalidated } = renderMutation(useUpdateExpense)
    await result.current.mutateAsync({ id: 'e1', updates: { cost: '20' } })
    expect(invalidated()).toEqual(expect.arrayContaining([expenseKeys.all, transactionKeys.all]))
    // never the bare-array form, which v5 reads as "invalidate everything"
    expect(invalidated()).not.toContain(undefined)
  })
})
