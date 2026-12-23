// Full data backup of every public table to local JSON files. No Docker needed.
//
// Run from the project folder:
//   node --env-file=.env.local scripts/backup-semester.mjs
//
// Output: backups/<label>-<timestamp>/<table>.json plus manifest.json.
// The script re-counts every table in the database after downloading and exits
// with an error if any file is missing rows, so a clean finish means the backup
// is complete. The backups/ folder is gitignored; it holds personal data
// (names, phones, addresses, GPAs, essays), so store it somewhere private.
// Photos and resumes in Storage are NOT included.

import { createClient } from '@supabase/supabase-js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SECRET_KEY
if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY. Run with: node --env-file=.env.local scripts/backup-semester.mjs')
  process.exit(1)
}

const label = process.argv[2] || 'fall2026'
const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })

// table -> primary key columns, used for stable paging
const TABLES = {
  rushees: ['id'],
  applications: ['id'],
  evaluations: ['id'],
  events: ['id'],
  event_attendance: ['id'],
  interviews: ['id'],
  interview_assignments: ['interview_id', 'brother_id', 'rushee_id'],
  interview_answers: ['interview_id', 'brother_id', 'rushee_id', 'question_id'],
  review_marks: ['reviewer_id', 'rushee_id'],
  starred_rushees: ['id'],
  personal_notes: ['id'],
  letter_reads: ['rushee_id', 'letter_key'],
  rushee_standing_staging: ['rushee_id'],
  bid_night_deck: ['id'],
  brother_rushee_interactions: ['id'],
  brother_event_attendance: ['id'],
  brothers: ['id'],
  brother_roles: ['id'],
  brother_invites: ['id'],
  user_profiles: ['id'],
  audit_log: ['id'],
  app_config: ['id'],
  site_content: ['id'],
  interview_questions: ['id'],
  interview_scripts: ['id'],
}

const PAGE = 1000
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const dir = join('backups', `${label}-${stamp}`)
mkdirSync(dir, { recursive: true })

const manifest = { created_at: new Date().toISOString(), project_url: url, tables: {} }
let failed = false

for (const [table, pk] of Object.entries(TABLES)) {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select('*').range(from, from + PAGE - 1)
    for (const col of pk) q = q.order(col, { ascending: true })
    const { data, error } = await q
    if (error) {
      console.error(`FAILED reading ${table}: ${error.message}`)
      process.exit(1)
    }
    rows.push(...data)
    if (data.length < PAGE) break
  }

  const { count, error: countError } = await supabase.from(table).select('*', { count: 'exact', head: true })
  if (countError) {
    console.error(`FAILED counting ${table}: ${countError.message}`)
    process.exit(1)
  }

  const ok = count === rows.length
  if (!ok) failed = true
  writeFileSync(join(dir, `${table}.json`), JSON.stringify(rows, null, 2))
  manifest.tables[table] = { rows_saved: rows.length, rows_in_database: count, ok }
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${table.padEnd(30)} saved ${rows.length} / database ${count}`)
}

writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))

if (failed) {
  console.error('\nBACKUP INCOMPLETE: at least one table did not match. Do NOT wipe. Folder: ' + dir)
  process.exit(1)
}
console.log('\nBACKUP COMPLETE and verified. Folder: ' + dir)
