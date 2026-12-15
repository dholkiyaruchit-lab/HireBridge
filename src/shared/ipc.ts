import { z } from 'zod'

export const jobTypeSchema = z.enum(['job', 'internship', 'trainee'])
export const applyMethodSchema = z.enum(['email', 'external', 'walk_in', 'unknown'])
export const applicationStatusSchema = z.enum([
  'applied',
  'replied',
  'interview',
  'offer',
  'rejected',
  'withdrawn'
])
export const atsProfileSchema = z.enum([
  'generic',
  'greenhouse',
  'lever',
  'ashby',
  'workday',
  'taleo',
  'icims',
  'smartrecruiters',
  'bamboohr'
])
export const sourceHealthSchema = z.enum(['healthy', 'challenged', 'disabled'])
export const aiProviderSchema = z.enum([
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
  'ollama',
  'nvidia',
  'opencode'
])

export const profileSchema = z.object({
  name: z.string(),
  email: z.string(),
  phone: z.string(),
  links: z.string(),
  headline: z.string(),
  summary: z.string()
})

export const resumeSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  filePath: z.string(),
  isDefault: z.boolean(),
  createdAt: z.string()
})

export const jobSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  company: z.string(),
  companyDomain: z.string().nullable(),
  location: z.string().nullable(),
  salaryText: z.string().nullable(),
  experienceText: z.string().nullable(),
  jobType: jobTypeSchema,
  applyMethod: applyMethodSchema,
  applyUrl: z.string().nullable(),
  url: z.string(),
  description: z.string(),
  postedAt: z.string().nullable(),
  savedAt: z.string().nullable(),
  hiddenAt: z.string().nullable(),
  matchScore: z.number().min(0).max(100).nullable()
})

export const jobFilterSchema = z
  .object({
    query: z.string().optional(),
    location: z.string().optional(),
    sources: z.array(z.string()).optional(),
    jobType: jobTypeSchema.optional(),
    savedOnly: z.boolean().optional(),
    includeHidden: z.boolean().optional(),
    minMatch: z.number().min(0).max(100).optional()
  })
  .strict()

export const contactSchema = z.object({
  id: z.number().int(),
  jobId: z.number().int(),
  name: z.string().nullable(),
  email: z.string(),
  role: z.string().nullable(),
  source: z.string(),
  confidence: z.number().min(0).max(1)
})

export const atsCheckSchema = z.object({
  id: z.string(),
  label: z.string(),
  passed: z.boolean(),
  fix: z.string().nullable()
})

export const atsResultSchema = z.object({
  score: z.number().min(0).max(100),
  matchedKeywords: z.array(z.string()),
  missingKeywords: z.array(z.string()),
  checklist: z.array(atsCheckSchema),
  fixes: z.array(z.string()),
  profile: atsProfileSchema,
  profileLabel: z.string(),
  cached: z.boolean()
})

export const emailDraftSchema = z.object({
  subject: z.string(),
  body: z.string()
})

export const emailSchema = z.object({
  id: z.number().int(),
  jobId: z.number().int().nullable(),
  toEmail: z.string(),
  subject: z.string(),
  body: z.string(),
  status: z.enum(['draft', 'sent', 'failed']),
  messageId: z.string().nullable(),
  sentAt: z.string().nullable(),
  error: z.string().nullable()
})

export const applicationSchema = z.object({
  id: z.number().int(),
  jobId: z.number().int(),
  status: applicationStatusSchema,
  appliedAt: z.string(),
  followUpAt: z.string().nullable(),
  notes: z.string()
})

export const sourceSchema = z.object({
  id: z.string(),
  source: z.string(),
  type: z.enum(['discover', 'company']),
  config: z.record(z.string(), z.unknown()),
  enabled: z.boolean(),
  health: sourceHealthSchema,
  lastRunAt: z.string().nullable()
})

export const savedSearchSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  sourceId: z.string(),
  query: z.object({ keywords: z.string(), location: z.string().optional() }),
  refreshMinutes: z.number().int().positive(),
  lastRunAt: z.string().nullable()
})

export const runResultSchema = z.object({
  inserted: z.number().int(),
  skipped: z.number().int(),
  errors: z.array(z.string())
})

export const projectIdeaSchema = z.object({
  id: z.number().int().optional(),
  title: z.string(),
  summary: z.string(),
  stack: z.array(z.string()),
  features: z.array(z.string()),
  resumeBullets: z.array(z.string())
})

export const learningStepSchema = z.object({
  skill: z.string(),
  action: z.string(),
  practice: z.string()
})

export const opencodeDetectionSchema = z.object({
  detected: z.boolean(),
  baseUrl: z.string(),
  model: z.string().nullable(),
  message: z.string()
})

export const roadmapTopicSchema = learningStepSchema

export const roadmapStageSchema = z.object({
  name: z.string(),
  topics: z.array(roadmapTopicSchema)
})

export const roadmapSchema = z.object({
  title: z.string(),
  stages: z.array(roadmapStageSchema)
})

const runRequestSchema = z.object({ savedSearchId: z.number().int() }).strict()

export const ipcContracts = {
  'app:info': {
    request: z.object({}).strict(),
    response: z.object({
      name: z.string(),
      version: z.string(),
      platform: z.string()
    })
  },

  'settings:get': {
    request: z.object({ key: z.string().min(1) }).strict(),
    response: z.object({ value: z.string().nullable() })
  },
  'settings:set': {
    request: z.object({ key: z.string().min(1), value: z.string() }).strict(),
    response: z.object({ ok: z.literal(true) })
  },

  'secrets:has': {
    request: z.object({ key: z.string().min(1) }).strict(),
    response: z.object({ has: z.boolean() })
  },
  'secrets:set': {
    request: z.object({ key: z.string().min(1), value: z.string().min(1) }).strict(),
    response: z.object({ ok: z.literal(true) })
  },
  'secrets:delete': {
    request: z.object({ key: z.string().min(1) }).strict(),
    response: z.object({ ok: z.literal(true) })
  },

  'profile:get': {
    request: z.object({}).strict(),
    response: profileSchema
  },
  'profile:set': {
    request: profileSchema.partial(),
    response: profileSchema
  },

  'resumes:list': {
    request: z.object({}).strict(),
    response: z.array(resumeSchema)
  },
  'resumes:import': {
    request: z
      .object({
        filePath: z.string().min(1).optional(),
        name: z.string().min(1).optional(),
        makeDefault: z.boolean().optional()
      })
      .strict(),
    response: resumeSchema
  },
  'resumes:remove': {
    request: z.object({ id: z.number().int() }).strict(),
    response: z.object({ ok: z.literal(true) })
  },
  'resumes:setDefault': {
    request: z.object({ id: z.number().int() }).strict(),
    response: z.object({ ok: z.literal(true) })
  },

  'ai:test': {
    request: z.object({ provider: aiProviderSchema, model: z.string().min(1) }).strict(),
    response: z.object({ ok: z.boolean(), message: z.string() })
  },
  'ai:learningPlan': {
    request: z
      .object({
        jdText: z.string().optional(),
        jobId: z.number().int().optional(),
        resumeId: z.number().int().optional(),
        missingKeywords: z.array(z.string()).optional()
      })
      .strict(),
    response: z.object({ steps: z.array(learningStepSchema) })
  },
  'ai:roadmap': {
    request: z
      .object({
        jdText: z.string().optional(),
        jobTitle: z.string().optional(),
        jobId: z.number().int().optional(),
        resumeId: z.number().int().optional(),
        missingKeywords: z.array(z.string()).optional()
      })
      .strict(),
    response: roadmapSchema
  },
  'ai:detectOpencode': {
    request: z.object({ baseUrl: z.string().optional() }).strict(),
    response: opencodeDetectionSchema
  },

  'jobs:query': {
    request: jobFilterSchema,
    response: z.array(jobSchema)
  },
  'jobs:get': {
    request: z.object({ id: z.number().int() }).strict(),
    response: jobSchema
  },
  'jobs:save': {
    request: z.object({ id: z.number().int(), saved: z.boolean() }).strict(),
    response: z.object({ ok: z.literal(true) })
  },
  'jobs:hide': {
    request: z.object({ id: z.number().int(), hidden: z.boolean() }).strict(),
    response: z.object({ ok: z.literal(true) })
  },

  'contacts:list': {
    request: z.object({ jobId: z.number().int() }).strict(),
    response: z.array(contactSchema)
  },
  'contacts:find': {
    request: z.object({ jobId: z.number().int() }).strict(),
    response: z.array(contactSchema)
  },
  'contacts:add': {
    request: z
      .object({
        jobId: z.number().int(),
        email: z.string().min(3),
        name: z.string().optional(),
        role: z.string().optional()
      })
      .strict(),
    response: contactSchema
  },

  'ats:scoreResume': {
    request: z
      .object({
        jdText: z.string().min(1),
        resumeId: z.number().int().optional(),
        jobId: z.number().int().optional(),
        profile: atsProfileSchema.optional()
      })
      .strict(),
    response: atsResultSchema
  },
  'ats:reportForJob': {
    request: z
      .object({
        jobId: z.number().int(),
        resumeId: z.number().int().optional(),
        profile: atsProfileSchema.optional()
      })
      .strict(),
    response: atsResultSchema
  },

  'emails:generate': {
    request: z
      .object({
        jobId: z.number().int(),
        resumeId: z.number().int(),
        contactId: z.number().int().optional(),
        basis: z.enum(['jd', 'resume', 'hybrid']).optional(),
        tone: z.enum(['formal', 'friendly']).optional(),
        length: z.enum(['short', 'standard']).optional()
      })
      .strict(),
    response: emailDraftSchema
  },
  'emails:send': {
    request: z
      .object({
        to: z.string().min(3),
        subject: z.string().min(1),
        body: z.string().min(1),
        jobId: z.number().int().optional(),
        contactId: z.number().int().optional(),
        resumeId: z.number().int().optional(),
        applicationId: z.number().int().optional()
      })
      .strict(),
    response: z.object({ emailId: z.number().int(), messageId: z.string() })
  },
  'emails:list': {
    request: z
      .object({
        jobId: z.number().int().optional(),
        applicationId: z.number().int().optional()
      })
      .strict(),
    response: z.array(emailSchema)
  },

  'applications:list': {
    request: z.object({ status: applicationStatusSchema.optional() }).strict(),
    response: z.array(applicationSchema)
  },
  'applications:create': {
    request: z
      .object({
        jobId: z.number().int(),
        status: applicationStatusSchema.optional(),
        notes: z.string().optional()
      })
      .strict(),
    response: applicationSchema
  },
  'applications:update': {
    request: z
      .object({
        id: z.number().int(),
        status: applicationStatusSchema.optional(),
        notes: z.string().optional(),
        followUpAt: z.string().nullable().optional()
      })
      .strict(),
    response: applicationSchema
  },

  'sources:list': {
    request: z.object({}).strict(),
    response: z.array(sourceSchema)
  },
  'sources:upsert': {
    request: z
      .object({
        id: z.string().min(1),
        source: z.string().min(1),
        type: z.enum(['discover', 'company']),
        enabled: z.boolean().optional(),
        config: z.record(z.string(), z.unknown()).optional()
      })
      .strict(),
    response: sourceSchema
  },
  'sources:runSearch': {
    request: runRequestSchema,
    response: runResultSchema
  },

  'savedSearches:list': {
    request: z.object({}).strict(),
    response: z.array(savedSearchSchema)
  },
  'savedSearches:upsert': {
    request: z
      .object({
        id: z.number().int().optional(),
        name: z.string().min(1),
        sourceId: z.string().min(1),
        query: z.object({ keywords: z.string().min(1), location: z.string().optional() }),
        refreshMinutes: z.number().int().positive().optional()
      })
      .strict(),
    response: savedSearchSchema
  },
  'savedSearches:remove': {
    request: z.object({ id: z.number().int() }).strict(),
    response: z.object({ ok: z.literal(true) })
  },
  'savedSearches:run': {
    request: z.object({ id: z.number().int() }).strict(),
    response: runResultSchema
  },

  'projects:suggest': {
    request: z
      .object({ jobId: z.number().int(), resumeId: z.number().int().optional() })
      .strict(),
    response: z.array(projectIdeaSchema)
  },
  'projects:list': {
    request: z.object({ jobId: z.number().int() }).strict(),
    response: z.array(projectIdeaSchema)
  },

  'wizard:gmailTest': {
    request: z.object({ user: z.string().min(3), appPassword: z.string().min(1) }).strict(),
    response: z.object({ ok: z.boolean(), message: z.string() })
  }
} as const

export type IpcChannel = keyof typeof ipcContracts

type ContractOf<C extends IpcChannel> = (typeof ipcContracts)[C]

export type IpcRequest<C extends IpcChannel> = ContractOf<C> extends {
  request: infer S extends z.ZodType
}
  ? z.infer<S>
  : never

export type IpcResponse<C extends IpcChannel> = ContractOf<C> extends {
  response: infer S extends z.ZodType
}
  ? z.infer<S>
  : never

export type Profile = z.infer<typeof profileSchema>
export type Resume = z.infer<typeof resumeSchema>
export type Job = z.infer<typeof jobSchema>
export type JobFilter = z.infer<typeof jobFilterSchema>
export type Contact = z.infer<typeof contactSchema>
export type AtsResult = z.infer<typeof atsResultSchema>
export type EmailDraft = z.infer<typeof emailDraftSchema>
export type EmailRecord = z.infer<typeof emailSchema>
export type Application = z.infer<typeof applicationSchema>
export type JobSourceInfo = z.infer<typeof sourceSchema>
export type SavedSearch = z.infer<typeof savedSearchSchema>
export type RunResult = z.infer<typeof runResultSchema>
export type ProjectIdea = z.infer<typeof projectIdeaSchema>
export type LearningStep = z.infer<typeof learningStepSchema>
export type RoadmapTopic = z.infer<typeof roadmapTopicSchema>
export type RoadmapStage = z.infer<typeof roadmapStageSchema>
export type Roadmap = z.infer<typeof roadmapSchema>
export type OpenCodeDetection = z.infer<typeof opencodeDetectionSchema>
