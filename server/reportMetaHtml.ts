import {
  PUBLIC_REPORT_ID_REGEX,
  projectPublicReportRecord,
  type PublicReportRecord,
} from '../src/lib/leadAndReportSchemas.ts'

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function formatMoneySummary(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'n/a'
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export interface SocialMetaTags {
  title: string
  description: string
  ogTitle: string
  ogDescription: string
  twitterTitle: string
  twitterDescription: string
  ogUrl: string | null
}

/**
 * Builds social preview metadata strictly from allowlisted public report fields.
 * Never includes private lead fields, emails, companies, roles, or DB details.
 */
export function buildPublicReportSocialMeta(
  rawReport: PublicReportRecord | null,
  shareUrl: string | null,
): SocialMetaTags {
  const report = projectPublicReportRecord(rawReport)
  if (!report) {
    const fallbackTitle = 'TokenTrim — Shared LLM Cost Optimization Report'
    const fallbackDesc =
      'View deterministic LLM baseline vs. optimized monthly cost analysis from TokenTrim by Meterline.'
    return {
      title: fallbackTitle,
      description: fallbackDesc,
      ogTitle: fallbackTitle,
      ogDescription: fallbackDesc,
      twitterTitle: fallbackTitle,
      twitterDescription: fallbackDesc,
      ogUrl: shareUrl,
    }
  }

  const savingsSegment =
    report.estimatedMonthlySavingsUsd !== null && report.estimatedMonthlySavingsUsd > 0
      ? `Save ${formatMoneySummary(report.estimatedMonthlySavingsUsd)}/mo${
          report.savingsPct !== null ? ` (${report.savingsPct}%)` : ''
        }`
      : 'Deterministic Cost Analysis'

  const title = `${report.title} (${savingsSegment}) — TokenTrim`
  const description = [
    `${report.workloadsCount} workload(s) evaluated (${report.resolvedCount} catalog resolved).`,
    report.currentMonthlySpendUsd !== null
      ? `Baseline: ${formatMoneySummary(report.currentMonthlySpendUsd)}/mo.`
      : null,
    report.optimizedMonthlySpendUsd !== null
      ? `Optimized: ${formatMoneySummary(report.optimizedMonthlySpendUsd)}/mo.`
      : null,
  ]
    .filter(Boolean)
    .join(' ')

  return {
    title,
    description,
    ogTitle: title,
    ogDescription: description,
    twitterTitle: title,
    twitterDescription: description,
    ogUrl: shareUrl,
  }
}

export function extractPublicReportIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/r\/([A-Za-z0-9_-]+)\/?$/)
  if (!match) return null
  const candidate = match[1] ?? ''
  return PUBLIC_REPORT_ID_REGEX.test(candidate) ? candidate : null
}

export function injectReportSocialMetaIntoHtml(
  html: string,
  meta: SocialMetaTags,
): string {
  const safeTitle = escapeHtml(meta.title)
  const safeDesc = escapeHtml(meta.description)
  const safeOgTitle = escapeHtml(meta.ogTitle)
  const safeOgDesc = escapeHtml(meta.ogDescription)
  const safeTwitterTitle = escapeHtml(meta.twitterTitle)
  const safeTwitterDesc = escapeHtml(meta.twitterDescription)

  // Strip existing baseline title, description, og:*, and twitter:* tags before injecting fresh ones
  let cleaned = html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name=["']description["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:[^"']+["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:[^"']+["'][^>]*>/gi, '')

  const tags = [
    `<title>${safeTitle}</title>`,
    `<meta name="description" content="${safeDesc}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="TokenTrim by Meterline" />`,
    `<meta property="og:title" content="${safeOgTitle}" />`,
    `<meta property="og:description" content="${safeOgDesc}" />`,
    meta.ogUrl ? `<meta property="og:url" content="${escapeHtml(meta.ogUrl)}" />` : null,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${safeTwitterTitle}" />`,
    `<meta name="twitter:description" content="${safeTwitterDesc}" />`,
  ]
    .filter(Boolean)
    .join('\n    ')

  return cleaned.replace(
    /<head([^>]*)>/i,
    (_match, attrs: string) => `<head${attrs}>\n    ${tags}`,
  )
}
