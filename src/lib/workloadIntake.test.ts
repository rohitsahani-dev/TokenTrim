import { describe, expect, it } from 'vitest'
import {
  buildWorkloadIntakeReview,
  matchWorkloadModelInCatalog,
  parseAndValidateAiExtractionPayload,
  rawWorkloadExtractionSchema,
  workloadIntakeRequestSchema,
} from './workloadIntake'

describe('workloadIntake — validation & catalog matching', () => {
  it('enforces minimum and maximum input description length', () => {
    expect(workloadIntakeRequestSchema.safeParse({ description: 'too short' }).success).toBe(
      false,
    )
    expect(
      workloadIntakeRequestSchema.safeParse({ description: 'a'.repeat(2001) }).success,
    ).toBe(false)
    expect(
      workloadIntakeRequestSchema.safeParse({
        description:
          'Customer support bot with 100,000 monthly requests on GPT-4.1.',
      }).success,
    ).toBe(true)
  })

  it('matches active, deprecated, alias, mismatch, and unsupported models deterministically', () => {
    const activeExact = matchWorkloadModelInCatalog('anthropic', 'claude-sonnet-5-5')
    expect(activeExact.status).toBe('matched_exact')
    expect(activeExact.catalogId).toBe('anthropic:claude-sonnet-5-5')

    const deprecatedMatch = matchWorkloadModelInCatalog('openai', 'GPT-4.1')
    expect(deprecatedMatch.status).toBe('matched_deprecated')
    expect(deprecatedMatch.apiModelId).toBe('gpt-4.1')
    expect(deprecatedMatch.replacementModelId).toBe('gpt-6-luna')

    const mismatch = matchWorkloadModelInCatalog('openai', 'claude-sonnet-5-5')
    expect(mismatch.status).toBe('provider_mismatch')
    expect(mismatch.resolvedWorkloadProvider).toBe('anthropic')

    const unsupported = matchWorkloadModelInCatalog('openai', 'gpt-99-experimental')
    expect(unsupported.status).toBe('unsupported_or_unknown')
    expect(unsupported.canonicalModelValue).toBe('gpt-99-experimental')
  })

  it('preserves missing fields as empty drafts without guessing defaults', () => {
    const parsed = rawWorkloadExtractionSchema.parse({
      name: 'Customer support chatbot',
      provider: 'openai',
      currentModel: 'GPT-4.1',
      monthlyRequests: 100000,
      avgInputTokens: 1500,
      avgOutputTokens: 300,
      taskType: 'chat_support',
      qualityRequirement: null,
      cacheablePrefixShare: null,
      batchEligibleShare: null,
      missingFields: ['qualityRequirement', 'cacheablePrefixShare', 'batchEligibleShare'],
      uncertainties: ['Quality tier was not specified.'],
    })

    const review = buildWorkloadIntakeReview(parsed)
    expect(review.draftValues.provider).toBe('openai')
    expect(review.draftValues.currentModel).toBe('gpt-4.1')
    expect(review.draftValues.monthlyRequests).toBe('100000')
    expect(review.draftValues.qualityRequirement).toBe('')
    expect(review.draftValues.cacheablePrefixShare).toBe('')
    expect(review.draftValues.batchEligibleShare).toBe('')
    expect(review.missingFields).toEqual([
      'qualityRequirement',
      'cacheablePrefixShare',
      'batchEligibleShare',
    ])
  })

  it('rejects malformed JSON and out-of-range AI outputs', () => {
    const invalidJson = parseAndValidateAiExtractionPayload('{not valid json')
    expect(invalidJson.ok).toBe(false)
    if (!invalidJson.ok) {
      expect(invalidJson.code).toBe('MALFORMED_AI_RESPONSE')
    }

    const negativeRequests = parseAndValidateAiExtractionPayload(
      JSON.stringify({
        name: 'Bad bot',
        monthlyRequests: -50,
        missingFields: [],
        uncertainties: [],
      }),
    )
    expect(negativeRequests.ok).toBe(false)
    if (!negativeRequests.ok) {
      expect(negativeRequests.code).toBe('INVALID_AI_SCHEMA')
    }
  })
})
