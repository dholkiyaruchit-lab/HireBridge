import type Database from 'better-sqlite3'

export interface Profile {
  name: string
  email: string
  phone: string
  links: string
  headline: string
  summary: string
}

const EMPTY_PROFILE: Profile = {
  name: '',
  email: '',
  phone: '',
  links: '',
  headline: '',
  summary: ''
}

export function getProfile(db: Database.Database): Profile {
  const row = db
    .prepare('SELECT name, email, phone, links, headline, summary FROM profile WHERE id = 1')
    .get() as Profile | undefined
  return row ?? { ...EMPTY_PROFILE }
}

export function upsertProfile(
  db: Database.Database,
  patch: Partial<Profile>
): Profile {
  const next = { ...getProfile(db), ...patch }
  db.prepare(
    `INSERT INTO profile (id, name, email, phone, links, headline, summary)
     VALUES (1, @name, @email, @phone, @links, @headline, @summary)
     ON CONFLICT (id) DO UPDATE SET
       name = excluded.name,
       email = excluded.email,
       phone = excluded.phone,
       links = excluded.links,
       headline = excluded.headline,
       summary = excluded.summary`
  ).run(next)
  return next
}
