import { describe, it, expect } from 'vitest'
import { engagementText } from '@/lib/domain/clientEngagement'

const norm = (s) => s?.replace(/\s/g, ' ')
const USD = { currency: 'USD', locale: 'en-US' }

// #295: the engagement summary writes the retainer in the Workspace currency.
describe('engagementText', () => {
  it('writes the retainer in the given currency', () => {
    const client = { client_type: 'monthly_retainer', avg_monthly_retainer: 5000 }
    expect(norm(engagementText(client, USD))).toBe('Retainer · $5,000/mo')
    expect(norm(engagementText(client, { currency: 'INR', locale: 'en-IN' }))).toBe('Retainer · ₹5,000/mo')
  })

  it('leaves the amount out when there is no retainer', () => {
    expect(engagementText({ client_type: 'project_based', avg_monthly_retainer: 0 }, USD)).toBe('Project')
    expect(engagementText({}, USD)).toBeNull()
    expect(engagementText({ is_internal: true }, USD)).toBe('Internal workspace')
  })
})
