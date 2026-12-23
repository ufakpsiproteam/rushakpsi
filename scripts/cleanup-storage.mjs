// Deletes Storage files that no database row points to any more (e.g. last
// semester's rushee photos, check-in photos and resumes after the wipe).
//
// 1) Preview (deletes nothing, prints a table):
//      node --env-file=.env.local scripts/cleanup-storage.mjs
// 2) Delete, then re-check and print a before/after table:
//      node --env-file=.env.local scripts/cleanup-storage.mjs --delete
//
// A file is KEPT if any of these columns still references it:
//   rushees.photo, event_attendance.photo_url, applications.resume_url
// Everything else in every bucket is deleted. Deleting here (Storage API)
// removes the actual files; deleting rows from storage.objects in SQL does not.

import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SECRET_KEY
if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY. Run with: node --env-file=.env.local scripts/cleanup-storage.mjs')
  process.exit(1)
}
const DELETE = process.argv.includes('--delete')
const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })

const mb = (bytes) => (bytes / 1048576).toFixed(1)

// Every column that can point at a stored file, as [table, column].
const REFERENCES = [
  ['rushees', 'photo'],
  ['event_attendance', 'photo_url'],
  ['applications', 'resume_url'],
]

async function referencedPaths() {
  const exact = new Set() // "bucket/path"
  const bare = new Set() // "path" (bucket unknown, kept in every bucket)
  for (const [table, column] of REFERENCES) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from(table).select(column).not(column, 'is', null).range(from, from + 999)
      if (error) throw new Error(`could not read ${table}.${column}: ${error.message}`)
      for (const row of data) {
        const value = String(row[column]).trim()
        if (!value || value === 'manual-checkin') continue
        const m = value.match(/\/storage\/v1\/(?:object|render\/image)\/(?:public|sign|authenticated)\/([^/?]+)\/([^?]+)/)
        if (m) exact.add(`${m[1]}/${decodeURIComponent(m[2])}`)
        else if (!value.startsWith('http')) bare.add(value.replace(/^\/+/, ''))
      }
      if (data.length < 1000) break
    }
  }
  return { exact, bare }
}

async function listAll(bucket, prefix = '') {
  const files = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000, offset })
    if (error) throw new Error(`could not list ${bucket}/${prefix}: ${error.message}`)
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name
      if (item.id === null) files.push(...(await listAll(bucket, path))) // folder
      else files.push({ path, size: item.metadata?.size ?? 0 })
    }
    if (data.length < 1000) break
  }
  return files
}

async function snapshot(refs) {
  const { data: buckets, error } = await supabase.storage.listBuckets()
  if (error) throw new Error(`could not list buckets: ${error.message}`)
  const result = []
  for (const b of buckets) {
    const files = await listAll(b.id)
    const inUse = files.filter((f) => refs.exact.has(`${b.id}/${f.path}`) || refs.bare.has(f.path))
    const unused = files.filter((f) => !inUse.includes(f))
    result.push({ bucket: b.id, files, inUse, unused })
  }
  return result
}

function printTable(title, snap) {
  console.log(`\n${title}`)
  console.table(
    snap.map((s) => ({
      bucket: s.bucket,
      files: s.files.length,
      'total MB': mb(s.files.reduce((a, f) => a + f.size, 0)),
      'in use (kept)': s.inUse.length,
      'unused (delete)': s.unused.length,
      'unused MB': mb(s.unused.reduce((a, f) => a + f.size, 0)),
    }))
  )
}

const refs = await referencedPaths()
console.log(`Files still referenced by the database: ${refs.exact.size + refs.bare.size}`)
const before = await snapshot(refs)
printTable(DELETE ? 'BEFORE delete' : 'PREVIEW (nothing deleted; re-run with --delete to delete the "unused" files)', before)

if (!DELETE) process.exit(0)

let failed = 0
for (const s of before) {
  for (let i = 0; i < s.unused.length; i += 100) {
    const batch = s.unused.slice(i, i + 100).map((f) => f.path)
    const { error } = await supabase.storage.from(s.bucket).remove(batch)
    if (error) {
      failed += batch.length
      console.error(`FAILED deleting ${batch.length} files from ${s.bucket}: ${error.message}`)
    }
  }
}

const after = await snapshot(refs)
printTable('AFTER delete (re-listed from Storage)', after)

const leftover = after.reduce((a, s) => a + s.unused.length, 0)
const keptBefore = before.reduce((a, s) => a + s.inUse.length, 0)
const keptAfter = after.reduce((a, s) => a + s.inUse.length, 0)
if (failed || leftover || keptAfter !== keptBefore) {
  console.error(`\nNOT CLEAN: ${failed} failed, ${leftover} unused files still present, in-use files ${keptBefore} -> ${keptAfter}`)
  process.exit(1)
}
console.log(`\nDONE: every unused file deleted, all ${keptAfter} in-use files still present.`)
