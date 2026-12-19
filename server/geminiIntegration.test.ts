import { describe, expect, it } from 'vitest'
import { parseAndValidateAiExtractionPayload } from '../src/lib/workloadIntake'
import { callGeminiWorkloadExtractor } from './workloadExtractHandler'

const configuredApiKey = process.env.GEMINI_API_KEY?.trim()

describe.runIf(Boolean(configuredApiKey))(
  'Gemini Live Integration (gemini-helium via @google/genai)',
  () => {
    it('extracts structured workload fields and flags omitted values without mocking', async () => {
      const prompt =
        'I operate a customer support chatbot with 100,000 requests per month, averaging 1,500 input tokens and 300 output tokens per request. It currently uses GPT-4.1.'

      const rawOutput = await callGeminiWorkloadExtractor(prompt, configuredApiKey!)
      const parsed = parseAndValidateAiExtractionPayload(rawOutput.text)

      expect(parsed.ok).toBe(true)
      if (!parsed.ok) return

      expect(parsed.extraction.monthlyRequests).toBe(100000)
      expect(parsed.extraction.avgInputTokens).toBe(1500)
      expect(parsed.extraction.avgOutputTokens).toBe(300)
      expect(parsed.extraction.provider).toBe('openai')
      expect(parsed.review.catalogMatch.apiModelId).toBe('gpt-4.1')
      expect(parsed.extraction.cacheablePrefixShare).toBeNull()
      expect(parsed.extraction.batchEligibleShare).toBeNull()
    }, 30_000)
  },
)
