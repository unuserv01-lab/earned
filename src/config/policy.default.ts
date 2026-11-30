// EARNED policy defaults — blueprint Lampiran A.
// Semua angka = nilai awal yang bisa disetel, BUKAN hasil derivasi statistik.
export const defaultPolicy = {
  category: {
    id: 'story_point_estimation',
    version: 1,
    scale: [1, 2, 3, 5, 8, 13, 21],
    tolerance: 1,
    ttlDays: 90,
  },
  evidence: {
    minForAssisted: 20, // backtest + live
    minLiveForAutonomous: 15, // live-shadow saja
    wilsonZ: 1.64,
    eceMinN: 30,
    bssMinForAssisted: 0,
    bssMinForAutonomous: 0.05,
    naiveMarginAutonomous: 0.05,
    demotionWindow: 10,
    noDemotionDaysForAutonomous: 14,
  },
  gate: {
    minConfidence: 0.6,
    overclaimMargin: 0.15,
    holdoutRate: 0.2,
  },
  naive: { lookbackClosedIssues: 50 },
  reality: { enabled: true },
} as const;

export type Policy = typeof defaultPolicy;
