import { useEffect, useState } from 'react'
import { useComposeStore, type EmailBasis, type EmailLength, type EmailTone } from '../stores/compose'

export interface ComposeProps {
  jobId: number
  contactId?: number
  onBack?: () => void
  onSent?: (result: { emailId: number; messageId: string }) => void
}

const inputClass = 'w-full rounded-md border border-line px-3 py-2 text-sm transition-shadow focus:border-accent focus:outline-none focus:ring-2 focus:ring-[#0f766e]/25'
const labelClass = 'block text-xs font-medium text-slate-600'
const primaryButtonClass =
  'rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'
const secondaryButtonClass =
  'rounded-md border border-line px-4 py-2 text-sm font-medium text-slate-700 hover:border-accent hover:text-accent disabled:opacity-50'

export default function Compose({
  jobId,
  contactId,
  onBack
}: ComposeProps): React.JSX.Element {
  const contacts = useComposeStore((state) => state.contacts)
  const resumes = useComposeStore((state) => state.resumes)
  const selectedContactId = useComposeStore((state) => state.selectedContactId)
  const selectedResumeId = useComposeStore((state) => state.selectedResumeId)
  const basis = useComposeStore((state) => state.basis)
  const tone = useComposeStore((state) => state.tone)
  const length = useComposeStore((state) => state.length)
  const subject = useComposeStore((state) => state.subject)
  const body = useComposeStore((state) => state.body)
  const loading = useComposeStore((state) => state.loading)
  const generating = useComposeStore((state) => state.generating)
  const sending = useComposeStore((state) => state.sending)
  const error = useComposeStore((state) => state.error)
  const notice = useComposeStore((state) => state.notice)
  const successMessageId = useComposeStore((state) => state.successMessageId)
  const confirmingSend = useComposeStore((state) => state.confirmingSend)
  const load = useComposeStore((state) => state.load)
  const generate = useComposeStore((state) => state.generate)
  const setSubject = useComposeStore((state) => state.setSubject)
  const setBody = useComposeStore((state) => state.setBody)
  const selectContact = useComposeStore((state) => state.selectContact)
  const selectResume = useComposeStore((state) => state.selectResume)
  const setBasis = useComposeStore((state) => state.setBasis)
  const setTone = useComposeStore((state) => state.setTone)
  const setLength = useComposeStore((state) => state.setLength)
  const saveTemplate = useComposeStore((state) => state.saveTemplate)
  const requestSend = useComposeStore((state) => state.requestSend)
  const confirmSend = useComposeStore((state) => state.confirmSend)
  const cancelSend = useComposeStore((state) => state.cancelSend)

  const [templateName, setTemplateName] = useState('')

  useEffect(() => {
    void load(jobId, contactId)
  }, [jobId, contactId, load])

  const selectedContact =
    contacts.find((contact) => contact.id === selectedContactId) ?? null
  const canSend =
    selectedContact !== null && subject.trim().length > 0 && body.trim().length > 0

  return (
    <section className="mx-auto w-full max-w-4xl space-y-5 p-8">
      <div>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mb-3 text-sm text-slate-500 hover:text-ink"
          >
            ← Back to job
          </button>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-ink">Compose application email</h1>
        <p className="mt-1 text-sm text-slate-500">
          Review every draft before sending. Nothing is sent until you confirm.
        </p>
      </div>

      {loading && (
        <p role="status" className="text-sm text-slate-500">
          Loading contacts and resumes…
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          {notice}
        </p>
      )}
      {successMessageId && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          Email sent! Message ID: {successMessageId}
        </p>
      )}

      <div className="space-y-4 rounded-xl border border-line bg-white p-6 shadow-card">
        <label className="block text-sm" htmlFor="compose-contact">
          <span className={`${labelClass} mb-1`}>Contact</span>
          <select
            id="compose-contact"
            value={selectedContactId === null ? '' : String(selectedContactId)}
            onChange={(event) =>
              selectContact(event.target.value ? Number(event.target.value) : null)
            }
            className={inputClass}
          >
            {contacts.length === 0 && (
              <option value="" disabled>
                No contacts found
              </option>
            )}
            {contacts.map((contact) => (
              <option key={contact.id} value={contact.id}>
                {contact.name ? `${contact.name} <${contact.email}>` : contact.email}
                {` · ${contact.source} · ${Math.round(contact.confidence * 100)}%`}
              </option>
            ))}
          </select>
        </label>
        {!selectedContact && (
          <p className="text-sm text-slate-500">
            Sending stays disabled until a contact is selected. Add one from the job&apos;s
            contact list first.
          </p>
        )}

        <label className="block text-sm" htmlFor="compose-resume">
          <span className={`${labelClass} mb-1`}>Resume attachment</span>
          <select
            id="compose-resume"
            value={selectedResumeId === null ? '' : String(selectedResumeId)}
            onChange={(event) =>
              selectResume(event.target.value ? Number(event.target.value) : null)
            }
            className={inputClass}
          >
            {resumes.length === 0 && (
              <option value="" disabled>
                No resumes found
              </option>
            )}
            {resumes.map((resume) => (
              <option key={resume.id} value={resume.id}>
                {resume.name}
                {resume.isDefault ? ' (default)' : ''}
              </option>
            ))}
          </select>
        </label>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="block text-sm" htmlFor="compose-basis">
            <span className={`${labelClass} mb-1`}>Basis</span>
            <select
              id="compose-basis"
              value={basis}
              onChange={(event) => setBasis(event.target.value as EmailBasis)}
              className={inputClass}
            >
              <option value="jd">JD match</option>
              <option value="resume">Resume highlight</option>
              <option value="hybrid">Hybrid</option>
            </select>
          </label>

          <label className="block text-sm" htmlFor="compose-tone">
            <span className={`${labelClass} mb-1`}>Tone</span>
            <select
              id="compose-tone"
              value={tone}
              onChange={(event) => setTone(event.target.value as EmailTone)}
              className={inputClass}
            >
              <option value="formal">Formal</option>
              <option value="friendly">Friendly</option>
            </select>
          </label>

          <label className="block text-sm" htmlFor="compose-length">
            <span className={`${labelClass} mb-1`}>Length</span>
            <select
              id="compose-length"
              value={length}
              onChange={(event) => setLength(event.target.value as EmailLength)}
              className={inputClass}
            >
              <option value="short">Short</option>
              <option value="standard">Standard</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          onClick={() => void generate()}
          disabled={generating || selectedResumeId === null}
          className={primaryButtonClass}
        >
          {generating ? 'Generating…' : 'Generate email'}
        </button>
      </div>

      <div className="space-y-4 rounded-xl border border-line bg-white p-6 shadow-card">
        <label className="block text-sm" htmlFor="compose-subject">
          <span className={`${labelClass} mb-1`}>Subject</span>
          <input
            id="compose-subject"
            type="text"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Application subject"
            className={inputClass}
          />
        </label>

        <label className="block text-sm" htmlFor="compose-body">
          <span className={`${labelClass} mb-1`}>Email body</span>
          <textarea
            id="compose-body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={10}
            placeholder="Your email draft…"
            className={inputClass}
          />
        </label>

        <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
          <label className="block flex-1 text-sm" htmlFor="template-name">
            <span className={`${labelClass} mb-1`}>Template name</span>
            <input
              id="template-name"
              type="text"
              value={templateName}
              onChange={(event) => setTemplateName(event.target.value)}
              placeholder="Fresher intro"
              className={inputClass}
            />
          </label>
          <button
            type="button"
            onClick={() => void saveTemplate(templateName)}
            disabled={!templateName.trim() || !subject.trim() || !body.trim()}
            className={secondaryButtonClass}
          >
            Save as template
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-white p-6 shadow-card">
        <button
          type="button"
          onClick={requestSend}
          disabled={!canSend || sending}
          className={primaryButtonClass}
        >
          Send email
        </button>
        {!selectedContact && (
          <span className="ml-3 text-sm text-slate-500">
            Choose a contact to enable sending.
          </span>
        )}

        {confirmingSend && selectedContact && (
          <div
            role="alertdialog"
            aria-label="Review before sending"
            className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4"
          >
            <p className="text-sm font-semibold text-amber-900">Review before sending</p>
            <p className="mt-2 text-sm text-amber-900">
              Recipient: <span className="font-medium">{selectedContact.email}</span>
            </p>
            <p className="text-sm text-amber-900">
              Subject: <span className="font-medium">{subject.trim()}</span>
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => void confirmSend()}
                disabled={sending}
                className={primaryButtonClass}
              >
                {sending ? 'Sending…' : 'Confirm send'}
              </button>
              <button
                type="button"
                onClick={cancelSend}
                disabled={sending}
                className={secondaryButtonClass}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
