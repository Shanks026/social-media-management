import { describe, it, expect } from 'vitest'
import { clientSections, legacyTabToSection } from '@/lib/clientRealm'

const everything = { finance: true, proposals: true, hasDocuments: true }
const nothing = { finance: false, proposals: false, hasDocuments: false }
const external = { is_internal: false }
const internal = { is_internal: true }

const groupsOf = (client, perms) =>
  clientSections(client, perms).map((g) => ({
    label: g.label,
    sections: g.sections.map((s) => s.value),
  }))

describe('clientSections', () => {
  it('returns every section in the agreed order and groups for an external Client with full access', () => {
    expect(groupsOf(external, everything)).toEqual([
      { label: 'Overview', sections: ['overview'] },
      { label: 'Work', sections: ['deliverables', 'tasks', 'campaigns', 'calendar'] },
      { label: 'Business', sections: ['proposals', 'billing', 'documents'] },
      { label: 'Manage', sections: ['settings'] },
    ])
  })

  it('shows only the always-on sections when the caller has no optional access', () => {
    expect(groupsOf(external, nothing)).toEqual([
      { label: 'Overview', sections: ['overview'] },
      { label: 'Work', sections: ['deliverables', 'tasks', 'campaigns', 'calendar'] },
      { label: 'Manage', sections: ['settings'] },
    ])
  })

  it('drops the Business group when all three of its sections are hidden', () => {
    const labels = clientSections(external, nothing).map((g) => g.label)
    expect(labels).not.toContain('Business')
  })

  it('shows Billing only with finance access', () => {
    const withFinance = groupsOf(external, { ...nothing, finance: true })
    expect(withFinance.find((g) => g.label === 'Business').sections).toEqual(['billing'])
  })

  it('shows Proposals only with the proposals permission', () => {
    const withProposals = groupsOf(external, { ...nothing, proposals: true })
    expect(withProposals.find((g) => g.label === 'Business').sections).toEqual(['proposals'])
  })

  it('shows Documents only with documents access', () => {
    const withDocs = groupsOf(external, { ...nothing, hasDocuments: true })
    expect(withDocs.find((g) => g.label === 'Business').sections).toEqual(['documents'])
  })

  it('never gives the Internal client Billing, even with finance access', () => {
    const business = groupsOf(internal, everything).find((g) => g.label === 'Business')
    expect(business.sections).toEqual(['proposals', 'documents'])
  })

  it('still gives the Internal client Campaigns, Tasks and Settings', () => {
    const all = groupsOf(internal, nothing).flatMap((g) => g.sections)
    expect(all).toEqual(['overview', 'deliverables', 'tasks', 'campaigns', 'calendar', 'settings'])
  })

  it('reports where each count comes from, and which sections carry none', () => {
    const byValue = Object.fromEntries(
      clientSections(external, everything).flatMap((g) => g.sections).map((s) => [s.value, s]),
    )
    expect(byValue.deliverables.countKey).toBe('total_deliverables')
    expect(byValue.tasks.countKey).toBe('total_tasks')
    expect(byValue.campaigns.countKey).toBe('total_campaigns')
    expect(byValue.overview.countKey).toBeNull()
    expect(byValue.settings.countKey).toBeNull()
  })

  it('labels the deliverables section "Deliverables", not "Workflow", and gives every section an icon', () => {
    const all = clientSections(external, everything).flatMap((g) => g.sections)
    expect(all.find((s) => s.value === 'deliverables').label).toBe('Deliverables')
    expect(all.every((s) => typeof s.icon === 'string' && s.icon.length > 0)).toBe(true)
  })
})

describe('legacyTabToSection', () => {
  it('renames workflow to deliverables and management to settings', () => {
    expect(legacyTabToSection('workflow')).toBe('deliverables')
    expect(legacyTabToSection('management')).toBe('settings')
  })

  it.each(['overview', 'tasks', 'campaigns', 'billing', 'proposals', 'documents', 'calendar'])(
    'keeps %s as the same section',
    (tab) => {
      expect(legacyTabToSection(tab)).toBe(tab)
    },
  )

  it.each([undefined, null, '', 'nonsense', 'Workflow', 'settings'])(
    'falls back to overview for %p',
    (tab) => {
      expect(legacyTabToSection(tab)).toBe('overview')
    },
  )
})
