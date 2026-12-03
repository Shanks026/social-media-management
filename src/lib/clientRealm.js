// Client realm sections (ADR 0012): which sections a Client shows, in what
// order and group, and where an old `?tab=` link lands. Pure: no JSX, no
// React. Icons are lucide names, resolved by the component that renders them.

const SECTIONS = [
  { group: 'Overview', value: 'overview', label: 'Overview', icon: 'PieChart', countKey: null },
  { group: 'Work', value: 'deliverables', label: 'Deliverables', icon: 'LayoutGrid', countKey: 'total_deliverables' },
  { group: 'Work', value: 'tasks', label: 'Tasks', icon: 'ListTodo', countKey: 'total_tasks' },
  { group: 'Work', value: 'campaigns', label: 'Campaigns', icon: 'Megaphone', countKey: 'total_campaigns' },
  { group: 'Work', value: 'calendar', label: 'Calendar', icon: 'Calendar', countKey: null },
  { group: 'Business', value: 'proposals', label: 'Proposals', icon: 'FileText', countKey: null, needs: 'proposals' },
  { group: 'Business', value: 'billing', label: 'Billing', icon: 'Receipt', countKey: null, needs: 'finance', externalOnly: true },
  { group: 'Business', value: 'documents', label: 'Documents', icon: 'FolderOpen', countKey: null, needs: 'hasDocuments' },
  { group: 'Manage', value: 'settings', label: 'Settings', icon: 'Settings2', countKey: null },
]

/**
 * @param {{ is_internal?: boolean }} client
 * @param {{ finance?: boolean, proposals?: boolean, hasDocuments?: boolean }} permissions
 * @returns {{ label: string, sections: object[] }[]} visible sections grouped in
 *   display order; a group with no visible section is dropped.
 */
export function clientSections(client, permissions = {}) {
  const groups = []
  for (const { group, needs, externalOnly, ...section } of SECTIONS) {
    if (needs && !permissions[needs]) continue
    if (externalOnly && client?.is_internal) continue
    let bucket = groups.find((g) => g.label === group)
    if (!bucket) {
      bucket = { label: group, sections: [] }
      groups.push(bucket)
    }
    bucket.sections.push({ ...section, visible: true })
  }
  return groups
}

const LEGACY_TABS = {
  overview: 'overview',
  workflow: 'deliverables',
  tasks: 'tasks',
  campaigns: 'campaigns',
  billing: 'billing',
  proposals: 'proposals',
  documents: 'documents',
  calendar: 'calendar',
  management: 'settings',
}

/** Maps an old `?tab=` value to its section; unknown or missing goes to overview. */
export function legacyTabToSection(tab) {
  return Object.hasOwn(LEGACY_TABS, tab) ? LEGACY_TABS[tab] : 'overview'
}
