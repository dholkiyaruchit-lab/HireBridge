import nodemailer from 'nodemailer'

export interface MailTransportOptions {
  from: string
  to: string
  subject: string
  text: string
  attachments?: { filename: string; path: string }[]
}

/**
 * The small surface the mailer needs from nodemailer. Tests inject a fake;
 * production uses the Gmail SMTP transport created here.
 */
export interface MailTransport {
  verify(): Promise<void>
  sendMail(options: MailTransportOptions): Promise<{ messageId: string }>
}

export interface SmtpTransportConfig {
  user: string
  appPassword: string
}

export const GMAIL_SMTP_HOST = 'smtp.gmail.com'
export const GMAIL_SMTP_PORT = 465

/**
 * Google shows App Passwords in four groups ("abcd efgh ijkl mnop"). Copying
 * keeps the spaces, so strip every whitespace character before authenticating.
 */
export function normalizeAppPassword(raw: string): string {
  return raw.replace(/\s+/g, '')
}

export function createSmtpTransport(config: SmtpTransportConfig): MailTransport {
  const transport = nodemailer.createTransport({
    host: GMAIL_SMTP_HOST,
    port: GMAIL_SMTP_PORT,
    secure: true,
    auth: {
      user: config.user,
      pass: normalizeAppPassword(config.appPassword)
    }
  })

  return {
    async verify() {
      await transport.verify()
    },
    async sendMail(options) {
      const info = await transport.sendMail(options)
      return { messageId: info.messageId }
    }
  }
}
