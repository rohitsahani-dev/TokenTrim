import { describe, expect, it } from 'vitest'
import { assessPortfolioCosts } from './costEngine'
import {
  buildPublicReportPayloadFromPortfolio,
  leadSubmissionSchema,
  projectPublicReportRecord,
} from './leadAndReportSchemas'
import { DEFAULT_SEED_WORKLOADS } from './workloadStorage'

describe('leadSubmissionSchema & public report allowlist projection', () => {
  it('validates and normalizes valid lead submissions and rejects invalid or oversized fields', () => {
    const valid = leadSubmissionSchema.safeParse({
      email: '  Founder@AcmeAI.com ',
      company: '  Acme AI  ',
      role: 'VP Engineering',
      monthlySpendBand: '10k_50k',
    })
    expect(valid.success).toBe(true)
    if (valid.success) {
      expect(valid.data.email).toBe('founder@acmeai.com')
      expect(valid.data.company).toBe('Acme AI')
      expect(valid.data.role).toBe('VP Engineering')
      expect(valid.data.monthlySpendBand).toBe('10k_50k')
    }

    expect(leadSubmissionSchema.safeParse({ email: '' }).success).toBe(false)
    expect(leadSubmissionSchema.safeParse({ email: 'not-an-email' }).success).toBe(false)
    expect(
      leadSubmissionSchema.safeParse({
        email: `${'a'.repeat(250)}@b.com`,
      }).success,
    ).toBe(false)
    expect(
      leadSubmissionSchema.safeParse({
        email: 'ok@acme.com',
        company: 'x'.repeat(121),
      }).success,
    ).toBe(false)
    // Rejects unknown fields cleanly
    expect(
      leadSubmissionSchema.safeParse({
        email: 'ok@acme.com',
        marketingOptIn: true,
      }).success,
    ).toBe(false)
  })

  it('builds sanitized public report payloads from portfolio assessments and strips non-allowlisted fields', () => {
    const portfolio = assessPortfolioCosts(DEFAULT_SEED_WORKLOADS)
    const payload = buildPublicReportPayloadFromPortfolio(
      portfolio,
      'Q4 Cost Optimization Audit',
    )

    expect(payload.workloadsCount).toBe(3)
    expect(payload.workloadBreakdowns).toHaveLength(3)

    // Simulate polluted database record containing private lead & internal DB fields
    const pollutedRecord = {
      ...payload,
      reportId: 'AbCdEfGhIjKlMnOpQrStUv',
      createdAt: '2026-12-19T00:00:00.000Z',
      email: 'ceo@private.example',
      company: 'Private Corp',
      role: 'CEO',
      monthlySpendBand: '50k_plus',
      leadId: 'lead-12345',
      supabaseUrl: 'https://secret.supabase.co',
      workloadBreakdowns: payload.workloadBreakdowns.map((w) => ({
        ...w,
        internalOwnerEmail: 'owner@private.example',
      })),
    }

    const projected = projectPublicReportRecord(pollutedRecord)
    expect(projected).not.toBeNull()
    const serialized = JSON.stringify(projected)
    expect(serialized).not.toContain('ceo@private.example')
    expect(serialized).not.toContain('Private Corp')
    expect(serialized).not.toContain('lead-12345')
    expect(serialized).not.toContain('secret.supabase.co')
    expect(serialized).not.toContain('owner@private.example')
  })
})
