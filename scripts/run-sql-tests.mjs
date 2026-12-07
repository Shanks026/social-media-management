// Runs the SQL tests in supabase/tests/ (plain psql scripts that raise on the
// first failed assertion and roll back, so order doesn't matter).
//
//   npm run test:sql                  every test, through the local stack's container
//   npm run test:sql -- refusal_keys  only files whose name contains the text
//
// With SQL_TEST_DB_URL set (CI), it runs psql against that URL instead of
// `docker exec` into supabase_db_tercero.
/* global process, console */
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'supabase/tests'
const filters = process.argv.slice(2)
const url = process.env.SQL_TEST_DB_URL

const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.test.sql'))
  .filter((f) => filters.length === 0 || filters.some((x) => f.includes(x)))
  .sort()

if (files.length === 0) {
  console.error(`No SQL tests match ${filters.join(', ') || '(none)'}`)
  process.exit(1)
}

const [cmd, args] = url
  ? ['psql', [url, '-q', '-v', 'ON_ERROR_STOP=1']]
  : ['docker', ['exec', '-i', 'supabase_db_tercero', 'psql', '-U', 'postgres', '-q', '-v', 'ON_ERROR_STOP=1']]

let failed = 0
for (const file of files) {
  const run = spawnSync(cmd, args, { input: readFileSync(join(DIR, file)), encoding: 'utf8' })
  if (run.error) {
    console.error(`Could not run ${cmd}: ${run.error.message}`)
    process.exit(1)
  }
  if (run.status === 0) {
    console.log(`ok   ${file}`)
  } else {
    failed += 1
    const lines = `${run.stdout}${run.stderr}`.trim().split('\n').slice(-8).join('\n')
    console.log(`FAIL ${file}\n${lines}\n`)
  }
}

console.log(`\n${files.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
