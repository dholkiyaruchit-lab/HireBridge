import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { openDatabase } from '../../src/main/db/database'
import { setSetting } from '../../src/main/db/repositories/settings'
import {
  CapExceededError,
  DuplicateSendError,
  createMailer,
  normalizeAppPassword,
  type MailTransport
} from '../../src/main/mailer/mailer'

let database: ReturnType<typeof openDatabase> | undefined
let jobCounter = 0

afterEach(() => {
  database?.close()
  database = undefined
})

function seedJob(db: ReturnType<typeof openDatabase>): number {
  jobCounter += 1
  const result = db
    .prepare(
      "INSERT INTO jobs (source_id, title, company, url, dedupe_hash) VALUES ('test', ?, 'Acme', 'https://example.com/job', ?)"
    )
    .run(`Developer ${jobCounter}`, `hash-${jobCounter}`)
  return Number(result.lastInsertRowid)
}

function fakeTransport(
  sendMail?: MailTransport['sendMail'],
  verify: MailTransport['verify'] = async () => undefined
): MailTransport {
  return {
    verify,
    sendMail: sendMail ?? (async () => ({ messageId: '<sent@test>' }))
  }
}

function makeMailer(
  db: ReturnType<typeof openDatabase>,
  transport: MailTransport,
  password: string | null = 'abcd efgh ijkl mnop'
) {
  return createMailer({
    db,
    user: 'me@gmail.com',
    getAppPassword: async () => password,
    transport
  })
}

describe('normalizeAppPassword', () => {
  test('strips every kind of whitespace from Google password groups', () => {
    expect(normalizeAppPassword('abcd efgh ijkl mnop')).toBe('abcdefghijklmnop')
    expect(normalizeAppPassword(' abcd\tefgh\nijkl  mnop ')).toBe('abcdefghijklmnop')
  })
})

describe('mailer', () => {
  test('sends through the transport and records a sent row', async () => {
    database = openDatabase(':memory:')
    const jobId = seedJob(database)
    const attachmentPath = join('C:', 'files', 'resume.pdf')
    let seenFrom = ''
    let seenTo = ''
    let seenFilename = ''

    const transport = fakeTransport(async (options) => {
      seenFrom = options.from
      seenTo = options.to
      seenFilename = options.attachments?.[0]?.filename ?? ''
      return { messageId: '<abc@gmail.com>' }
    })
    const mailer = makeMailer(database, transport)

    const result = await mailer.send(
      {
        to: 'hr@acme.com',
        subject: 'Application for Developer',
        body: 'Hello, please find my resume attached.',
        attachmentPath
      },
      { jobId }
    )

    expect(result).toEqual({ messageId: '<abc@gmail.com>' })
    expect(seenFrom).toBe('me@gmail.com')
    expect(seenTo).toBe('hr@acme.com')
    expect(seenFilename).toBe('resume.pdf')

    const row = database
      .prepare('SELECT status, message_id, sent_at, to_email FROM emails WHERE job_id = ?')
      .get(jobId) as {
      status: string
      message_id: string
      sent_at: string
      to_email: string
    }
    expect(row.status).toBe('sent')
    expect(row.message_id).toBe('<abc@gmail.com>')
    expect(row.sent_at).not.toBeNull()
    expect(row.to_email).toBe('hr@acme.com')
  })

  test('enforces the daily cap before inserting a row', async () => {
    database = openDatabase(':memory:')
    setSetting(database, 'email.dailyCap', '2')
    const mailer = makeMailer(database, fakeTransport())

    const firstJob = seedJob(database)
    const secondJob = seedJob(database)
    const thirdJob = seedJob(database)

    await mailer.send(
      { to: 'one@acme.com', subject: 'Application', body: 'Hi' },
      { jobId: firstJob }
    )
    await mailer.send(
      { to: 'two@acme.com', subject: 'Application', body: 'Hi' },
      { jobId: secondJob }
    )

    await expect(
      mailer.send({ to: 'three@acme.com', subject: 'Application', body: 'Hi' }, { jobId: thirdJob })
    ).rejects.toBeInstanceOf(CapExceededError)

    const count = database.prepare('SELECT COUNT(*) AS total FROM emails').get() as {
      total: number
    }
    expect(count.total).toBe(2)
  })

  test('blocks the same recipient for the same job within 7 days', async () => {
    database = openDatabase(':memory:')
    setSetting(database, 'email.dailyCap', '50')
    const mailer = makeMailer(database, fakeTransport())
    const jobId = seedJob(database)

    await mailer.send(
      { to: 'HR@Acme.com', subject: 'Application', body: 'Hi' },
      { jobId }
    )

    await expect(
      mailer.send({ to: 'hr@acme.com', subject: 'Follow up', body: 'Hi again' }, { jobId })
    ).rejects.toBeInstanceOf(DuplicateSendError)

    const otherJob = seedJob(database)
    await expect(
      mailer.send({ to: 'hr@acme.com', subject: 'Application', body: 'Hi' }, { jobId: otherJob })
    ).resolves.toMatchObject({ messageId: '<sent@test>' })
  })

  test('records a failed row and rethrows transport errors', async () => {
    database = openDatabase(':memory:')
    const jobId = seedJob(database)
    const transport = fakeTransport(async () => {
      throw new Error('smtp down')
    })
    const mailer = makeMailer(database, transport)

    await expect(
      mailer.send({ to: 'hr@acme.com', subject: 'Application', body: 'Hi' }, { jobId })
    ).rejects.toMatchObject({ code: 'send_failed' })

    const row = database
      .prepare('SELECT status, error FROM emails WHERE job_id = ?')
      .get(jobId) as { status: string; error: string }
    expect(row.status).toBe('failed')
    expect(row.error).toContain('smtp down')
  })

  test('tests the connection and returns actionable failures', async () => {
    database = openDatabase(':memory:')
    const okMailer = makeMailer(database, fakeTransport())
    expect(await okMailer.testConnection()).toEqual({ ok: true })

    const badMailer = makeMailer(
      database,
      fakeTransport(undefined, async () => {
        throw new Error('535 authentication failed')
      })
    )
    const failure = await badMailer.testConnection()
    expect(failure.ok).toBe(false)
    if (!failure.ok) expect(failure.error).toContain('535 authentication failed')

    const missing = makeMailer(database, fakeTransport(), null)
    const missingResult = await missing.testConnection()
    expect(missingResult.ok).toBe(false)
    if (!missingResult.ok) expect(missingResult.error).toMatch(/app password/i)
  })
})
