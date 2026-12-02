import { describe, it, expect } from 'vitest'

// The agent docs are read as the truth about the codebase, so they are checked
// against the code from the outside: a named path either exists or it does not,
// a route is either documented or it is not. Wording is never asserted on.
// Identifiers (SQL functions, columns, flags) and feature docs are out of scope
// by decision. There is no file system in jsdom, so everything comes through
// Vite: `?raw` for text that is read, keys alone for files that only must exist.

// Vite reads glob options statically, so each call spells them out.
const agentDocs = import.meta.glob(
  ['/CLAUDE.md', '/.claude/CLAUDE.md', '/.claude/rules/*.md', '/.claude/skills/**/*.md'],
  { query: '?raw', import: 'default', eager: true },
)
const app = import.meta.glob('/src/App.jsx', { query: '?raw', import: 'default', eager: true })[
  '/src/App.jsx'
]

const sourceFiles = [
  ...Object.keys(import.meta.glob('/src/**/*')),
  ...Object.keys(import.meta.glob('/supabase/**/*')),
  ...Object.keys(import.meta.glob('/*.{js,cjs,mjs}')),
  '/src/tests/docs/docDrift.test.js', // a glob leaves out the file it runs in
].map((p) => p.slice(1))
const sourceSet = new Set(sourceFiles)

// Example file names a convention uses to show a naming style, not real files.
const EXAMPLE_NAMES = new Set(['camelCase.js', 'PascalCase.jsx'])

const exists = (path) => {
  const clean = path.replace(/\/$/, '')
  return sourceSet.has(clean) || sourceFiles.some((f) => f.startsWith(`${clean}/`))
}

const basenames = new Set(sourceFiles.map((f) => f.split('/').pop()))

// Directory-style `src/...` and `supabase/...` paths, then bare `Name.jsx` files.
const PATH = /\b((?:src|supabase)\/[\w./@-]*[\w/@-])/g
const FILE = /(?<![\w/.-])([A-Za-z][\w-]*\.(?:jsx?|ts|tsx))\b/g

function namedPaths(text) {
  const paths = [...text.matchAll(PATH)].map((m) => m[1]).filter((p) => !/[<*]|xxx/i.test(p))
  const files = [...text.matchAll(FILE)].map((m) => m[1]).filter((f) => !EXAMPLE_NAMES.has(f))
  return { paths, files }
}

describe('agent docs name code that exists', () => {
  it('reads the docs and the source tree', () => {
    expect(Object.keys(agentDocs)).toContain('/CLAUDE.md')
    expect(Object.keys(agentDocs)).toContain('/.claude/CLAUDE.md')
    expect(Object.keys(agentDocs)).toContain('/.claude/rules/routing.md')
    expect(sourceFiles.length).toBeGreaterThan(200)
  })

  it('every named source path exists', () => {
    const missing = []
    for (const [doc, text] of Object.entries(agentDocs)) {
      for (const p of namedPaths(text).paths) if (!exists(p)) missing.push(`${doc}: ${p}`)
    }
    expect(missing).toEqual([])
  })

  it('every named source file exists', () => {
    const missing = []
    for (const [doc, text] of Object.entries(agentDocs)) {
      for (const f of namedPaths(text).files) if (!basenames.has(f)) missing.push(`${doc}: ${f}`)
    }
    expect(missing).toEqual([])
  })
})

describe('the routing rule lists every route', () => {
  // Absolute route paths from the router. A relative path (a nested route) is
  // joined onto the nearest absolute path before it, its parent.
  function routePaths(source) {
    const found = []
    let parent = ''
    for (const [, path] of source.matchAll(/<Route\b[^>]*?\bpath="([^"]+)"/g)) {
      if (path === '*') continue
      if (path.startsWith('/')) {
        found.push(path)
        parent = path
      } else {
        found.push(`${parent}/${path}`)
      }
    }
    return found
  }

  const routing = agentDocs['/.claude/rules/routing.md']
  const documented = (path) => {
    const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?<![\\w/:*-])${escaped}(?![\\w/:*-])`).test(routing)
  }

  it('finds the router paths', () => {
    expect(routePaths(app).length).toBeGreaterThan(30)
  })

  it('every route in App.jsx appears in routing.md', () => {
    expect(routePaths(app).filter((p) => !documented(p))).toEqual([])
  })
})

describe('the architecture map lists every edge function', () => {
  const deployed = Object.keys(import.meta.glob('/supabase/functions/*/index.ts'))
    .map((p) => p.split('/')[3])
    .filter((name) => !name.startsWith('_'))
    .sort()

  // `- `name`` bullets between the Edge Functions heading and the next heading.
  function listedFunctions(text) {
    const lines = text.split('\n')
    const start = lines.findIndex((l) => /^(#+ |\*\*).*edge functions/i.test(l))
    if (start === -1) return []
    const names = []
    for (const line of lines.slice(start + 1)) {
      if (/^#/.test(line)) break
      const m = line.match(/^- `([a-z0-9-]+)`/)
      if (m) names.push(m[1])
    }
    return names.sort()
  }

  it('finds the deployed functions', () => {
    expect(deployed.length).toBeGreaterThan(10)
  })

  it('.claude/CLAUDE.md lists exactly the functions in supabase/functions', () => {
    expect(listedFunctions(agentDocs['/.claude/CLAUDE.md'])).toEqual(deployed)
  })
})
