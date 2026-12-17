export const WORKLOAD_PROVIDERS = [
  'openai',
  'anthropic',
  'google',
  'mistral',
  'deepseek',
  'together',
] as const

export type WorkloadProvider = (typeof WORKLOAD_PROVIDERS)[number]

export const TASK_TYPES = [
  'chat_support',
  'summarization',
  'classification',
  'code_generation',
  'extraction',
  'reasoning',
  'other',
] as const

export type TaskType = (typeof TASK_TYPES)[number]

export const QUALITY_REQUIREMENTS = [
  'economy',
  'balanced',
  'high',
  'frontier',
] as const

export type QualityRequirement = (typeof QUALITY_REQUIREMENTS)[number]

export interface WorkloadInput {
  name: string
  provider: WorkloadProvider
  currentModel: string
  monthlyRequests: number
  avgInputTokens: number
  avgOutputTokens: number
  taskType: TaskType
  qualityRequirement: QualityRequirement
  cacheablePrefixShare: number
  batchEligibleShare: number
}

export interface Workload extends WorkloadInput {
  id: string
  color: string
  createdAt: string
  updatedAt: string
}

export const PROVIDER_META: Record<
  WorkloadProvider,
  { label: string; color: string; exampleModel: string }
> = {
  openai: {
    label: 'OpenAI',
    color: '#9b8cff',
    exampleModel: 'GPT-4.1',
  },
  anthropic: {
    label: 'Anthropic',
    color: '#e5a46b',
    exampleModel: 'Claude Sonnet 4',
  },
  google: {
    label: 'Google Gemini',
    color: '#65c9a6',
    exampleModel: 'Gemini 2.5 Flash',
  },
  mistral: {
    label: 'Mistral',
    color: '#f472b6',
    exampleModel: 'Mistral Large',
  },
  deepseek: {
    label: 'DeepSeek',
    color: '#60a5fa',
    exampleModel: 'DeepSeek Chat',
  },
  together: {
    label: 'Hosted Open-Weight (Together AI)',
    color: '#34d399',
    exampleModel: 'Llama 3.3 70B',
  },
}

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  chat_support: 'Customer & chat support',
  summarization: 'Document summarization',
  classification: 'Classification & routing',
  code_generation: 'Code generation & review',
  extraction: 'Structured extraction',
  reasoning: 'Complex reasoning',
  other: 'Other',
}

export const QUALITY_REQUIREMENT_LABELS: Record<QualityRequirement, string> = {
  economy: 'Economy (cost-first)',
  balanced: 'Balanced (cost & quality)',
  high: 'High (production precision)',
  frontier: 'Frontier (maximum capability)',
}
