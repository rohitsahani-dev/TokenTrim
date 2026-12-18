import type { ExecutionPreference, WorkloadCostOptions } from '../../types/costEngine'

export interface GlobalSimulatorConfig {
  enableCacheAssumptions: boolean
  cacheHitRatePct: number
  ttlTier: '5m' | '1h'
  executionPreference: ExecutionPreference
  offPeakUtcSharePct: string
  committedEnabled: boolean
  committedSharePct: number
  committedAcknowledged: boolean
}

export const DEFAULT_SIMULATOR_CONFIG: GlobalSimulatorConfig = {
  enableCacheAssumptions: false,
  cacheHitRatePct: 75,
  ttlTier: '5m',
  executionPreference: 'standard',
  offPeakUtcSharePct: '',
  committedEnabled: false,
  committedSharePct: 50,
  committedAcknowledged: false,
}

export function buildCostOptionsFromConfig(cfg: GlobalSimulatorConfig): WorkloadCostOptions {
  const parsedOffPeak =
    cfg.offPeakUtcSharePct.trim() === '' ? undefined : Number(cfg.offPeakUtcSharePct)

  return {
    cacheReuseAssumptions: cfg.enableCacheAssumptions
      ? {
          mode: 'hit_rate_pct',
          cacheHitRatePct: cfg.cacheHitRatePct,
          ttlTier: cfg.ttlTier,
        }
      : undefined,
    executionPreference: cfg.executionPreference,
    spotPreemptionAccepted: cfg.executionPreference === 'fireworks_spot',
    flexLatencyAccepted: cfg.executionPreference === 'fireworks_flex',
    offPeakUtcSharePct:
      parsedOffPeak !== undefined && Number.isFinite(parsedOffPeak)
        ? Math.max(0, Math.min(100, parsedOffPeak))
        : undefined,
    hypotheticalCommittedCapacity: cfg.committedEnabled
      ? {
          enabled: true,
          eligibleSharePct: cfg.committedSharePct,
          acknowledgedAssumptionOnly: cfg.committedAcknowledged,
        }
      : undefined,
  }
}
