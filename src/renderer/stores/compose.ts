import { create } from 'zustand'
import type { Contact, Resume } from '../../shared/ipc'
import { invoke } from '../lib/ipc'

export type EmailBasis = 'jd' | 'resume' | 'hybrid'
export type EmailTone = 'formal' | 'friendly'
export type EmailLength = 'short' | 'standard'

export interface EmailTemplate {
  name: string
  subject: string
  body: string
}

export interface ComposeState {
  jobId: number | null
  contacts: Contact[]
  resumes: Resume[]
  templates: EmailTemplate[]
  selectedContactId: number | null
  selectedResumeId: number | null
  basis: EmailBasis
  tone: EmailTone
  length: EmailLength
  subject: string
  body: string
  signature: string
  loading: boolean
  generating: boolean
  sending: boolean
  error: string | null
  notice: string | null
  successMessageId: string | null
  confirmingSend: boolean
  load(jobId: number, contactId?: number): Promise<void>
  generate(): Promise<void>
  setSubject(subject: string): void
  setBody(body: string): void
  selectContact(id: number | null): void
  selectResume(id: number | null): void
  setBasis(basis: EmailBasis): void
  setTone(tone: EmailTone): void
  setLength(length: EmailLength): void
  saveTemplate(name: string): Promise<void>
  requestSend(): void
  confirmSend(): Promise<void>
  cancelSend(): void
  reset(): void
}

const initialState = {
  jobId: null as number | null,
  contacts: [] as Contact[],
  resumes: [] as Resume[],
  templates: [] as EmailTemplate[],
  selectedContactId: null as number | null,
  selectedResumeId: null as number | null,
  basis: 'hybrid' as EmailBasis,
  tone: 'formal' as EmailTone,
  length: 'standard' as EmailLength,
  subject: '',
  body: '',
  signature: '',
  loading: false,
  generating: false,
  sending: false,
  error: null as string | null,
  notice: null as string | null,
  successMessageId: null as string | null,
  confirmingSend: false
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function parseTemplates(raw: string | null): EmailTemplate[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (entry): entry is EmailTemplate =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as EmailTemplate).name === 'string' &&
        typeof (entry as EmailTemplate).subject === 'string' &&
        typeof (entry as EmailTemplate).body === 'string'
    )
  } catch {
    return []
  }
}

export const useComposeStore = create<ComposeState>()((set, get) => ({
  ...initialState,

  async load(jobId, contactId) {
    set({ jobId, loading: true, error: null, notice: null, successMessageId: null })
    const [
      contactsResult,
      resumesResult,
      templatesResult,
      signatureResult,
      basisResult,
      toneResult,
      lengthResult
    ] = await Promise.allSettled([
      invoke('contacts:list', { jobId }),
      invoke('resumes:list', {}),
      invoke('settings:get', { key: 'email.templates' }),
      invoke('settings:get', { key: 'email.signature' }),
      invoke('settings:get', { key: 'composer.basis' }),
      invoke('settings:get', { key: 'composer.tone' }),
      invoke('settings:get', { key: 'composer.length' })
    ])

    const contacts =
      contactsResult.status === 'fulfilled' ? contactsResult.value : []
    const resumes =
      resumesResult.status === 'fulfilled' ? resumesResult.value : []
    const defaultResume =
      resumes.find((resume) => resume.isDefault) ?? resumes[0]
    const preselectedContact =
      contactId !== undefined && contacts.some((contact) => contact.id === contactId)
        ? contactId
        : (contacts[0]?.id ?? null)

    const savedBasis =
      basisResult.status === 'fulfilled' ? basisResult.value.value : null
    const savedTone =
      toneResult.status === 'fulfilled' ? toneResult.value.value : null
    const savedLength =
      lengthResult.status === 'fulfilled' ? lengthResult.value.value : null

    set({
      contacts,
      resumes,
      templates:
        templatesResult.status === 'fulfilled'
          ? parseTemplates(templatesResult.value.value)
          : [],
      signature:
        signatureResult.status === 'fulfilled'
          ? (signatureResult.value.value ?? '')
          : '',
      ...(savedBasis === 'jd' || savedBasis === 'resume' || savedBasis === 'hybrid'
        ? { basis: savedBasis as EmailBasis }
        : {}),
      ...(savedTone === 'formal' || savedTone === 'friendly'
        ? { tone: savedTone as EmailTone }
        : {}),
      ...(savedLength === 'short' || savedLength === 'standard'
        ? { length: savedLength as EmailLength }
        : {}),
      selectedContactId: preselectedContact,
      selectedResumeId: defaultResume ? defaultResume.id : null,
      loading: false,
      error:
        contactsResult.status === 'rejected'
          ? errorMessage(contactsResult.reason)
          : resumesResult.status === 'rejected'
            ? errorMessage(resumesResult.reason)
            : null
    })
  },

  async generate() {
    const state = get()
    if (state.jobId === null) return
    if (state.selectedResumeId === null) {
      set({ error: 'Choose a resume attachment before generating the email.' })
      return
    }

    set({ generating: true, error: null })
    try {
      const draft = await invoke('emails:generate', {
        jobId: state.jobId,
        resumeId: state.selectedResumeId,
        ...(state.selectedContactId !== null
          ? { contactId: state.selectedContactId }
          : {}),
        basis: state.basis,
        tone: state.tone,
        length: state.length
      })
      const trimmedSignature = state.signature.trim()
      const bodyWithSignature =
        trimmedSignature && !draft.body.includes(trimmedSignature)
          ? `${draft.body.trim()}\n\n${trimmedSignature}`
          : draft.body
      set({ subject: draft.subject, body: bodyWithSignature, generating: false })
    } catch (error) {
      set({ generating: false, error: errorMessage(error) })
    }
  },

  setSubject(subject) {
    set({ subject })
  },
  setBody(body) {
    set({ body })
  },
  selectContact(id) {
    set({ selectedContactId: id })
  },
  selectResume(id) {
    set({ selectedResumeId: id })
  },
  setBasis(basis) {
    set({ basis })
  },
  setTone(tone) {
    set({ tone })
  },
  setLength(length) {
    set({ length })
  },

  async saveTemplate(name) {
    const trimmed = name.trim()
    const state = get()
    if (!trimmed) {
      set({ error: 'Give the template a name first.' })
      return
    }
    if (!state.subject.trim() || !state.body.trim()) {
      set({ error: 'Write a subject and body before saving a template.' })
      return
    }

    const template: EmailTemplate = {
      name: trimmed,
      subject: state.subject,
      body: state.body
    }
    const templates = [
      ...state.templates.filter((entry) => entry.name !== trimmed),
      template
    ]

    try {
      await invoke('settings:set', {
        key: 'email.templates',
        value: JSON.stringify(templates)
      })
      set({ templates, notice: `Template saved: ${trimmed}`, error: null })
    } catch (error) {
      set({ error: errorMessage(error) })
    }
  },

  requestSend() {
    const state = get()
    if (!state.selectedContactId) return
    if (!state.subject.trim() || !state.body.trim()) {
      set({ error: 'Write a subject and email body before sending.' })
      return
    }
    set({ confirmingSend: true, error: null, successMessageId: null })
  },

  async confirmSend() {
    const state = get()
    const contact = state.contacts.find(
      (entry) => entry.id === state.selectedContactId
    )
    if (!contact || state.jobId === null) return

    set({ sending: true, error: null })
    try {
      const result = await invoke('emails:send', {
        to: contact.email,
        subject: state.subject.trim(),
        body: state.body.trim(),
        jobId: state.jobId,
        contactId: contact.id,
        ...(state.selectedResumeId !== null ? { resumeId: state.selectedResumeId } : {})
      })
      set({
        sending: false,
        confirmingSend: false,
        successMessageId: result.messageId,
        error: null
      })
    } catch (error) {
      set({ sending: false, confirmingSend: false, error: errorMessage(error) })
    }
  },

  cancelSend() {
    set({ confirmingSend: false })
  },

  reset() {
    set({ ...initialState, contacts: [], resumes: [], templates: [] })
  }
}))
