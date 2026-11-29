import type {
  ComparisonItem,
  ComparisonSeries,
  GridPoint,
  SeriesPoint,
} from '../types/protocol';

export interface SeriesWindowMetrics {
  series: ComparisonSeries;
  /** Cumulative return over the common window: (lastNav / baseNav) - 1; null if no complete week */
  cumulativeReturn: number | null;
  /** Non-negative weekly-close max drawdown over the common window including baseline */
  maxWeeklyDrawdown: number | null;
  /** Per-grid-point cumulative return array aligned with commonDates */
  returns: number[];
  /** Latest non-null complete-week (or baseline) date this series has on its own */
  ownLatestDate: string | null;
  /** If stopped early because of a missing point on this series, capture the first missing date and reason */
  firstMissingDate: string | null;
  firstMissingReason: string | null;
}

export interface CommonWindowAnalysis {
  /** Selected series in strict slot order: [benchmark, compared, optionalReference] */
  benchmark: SeriesWindowMetrics;
  compared: SeriesWindowMetrics;
  reference: SeriesWindowMetrics | null;
  /** All selected series metrics in order */
  allSelected: SeriesWindowMetrics[];
  /** Common contiguous prefix of baseline + week_close dates with non-null nav on all selected series */
  commonDates: string[];
  /** True if there is at least 1 complete week beyond baseline */
  hasComparableWeek: boolean;
  startDate: string | null;
  endDate: string | null;
  /** compared.cumulativeReturn - benchmark.cumulativeReturn (in decimal, e.g. 0.01 = +1.00 pp) */
  spread: number | null;
  /** True if common window stopped before the grid's last complete week because at least one selected series had nav: null */
  truncatedByMissingData: boolean;
  /** True when mixing index_price_return with account_total_return / index_total_return */
  hasReturnBasisMismatch: boolean;
  /** True when mixing full-equity market_index (~100%) with partial-equity portfolio */
  hasExposureDifference: boolean;
}

export interface QuickPreset {
  id: string;
  label: string;
  benchmarkId: string;
  comparedId: string;
  referenceId: string | null;
}

/**
 * Computes common-window metrics strictly following protocol rules:
 * 1. Keep only 'baseline' and 'week_close' from grid (ignore 'partial_week').
 * 2. Scan ascending from baseline; stop before the first date where ANY selected series has nav === null.
 * 3. Never skip gaps, never carry forward previous values, never interpolate.
 * 4. Weekly-close max drawdown includes baseline and outputs a non-negative number.
 */
export function computeCommonWindow(
  comparison: ComparisonItem,
  benchmarkId: string,
  comparedId: string,
  referenceId: string | null = null
): CommonWindowAnalysis {
  const byId = new Map<string, ComparisonSeries>();
  for (const s of comparison.series) {
    byId.set(s.id, s);
  }

  const benchmarkSeries = byId.get(benchmarkId) ?? comparison.series[0];
  const comparedSeries = byId.get(comparedId) ?? comparison.series[1] ?? comparison.series[0];
  const referenceSeries =
    referenceId && referenceId !== benchmarkSeries.id && referenceId !== comparedSeries.id
      ? (byId.get(referenceId) ?? null)
      : null;

  const selectedList: ComparisonSeries[] = referenceSeries
    ? [benchmarkSeries, comparedSeries, referenceSeries]
    : [benchmarkSeries, comparedSeries];

  // Filter grid to baseline and week_close only, preserving ascending order
  const eligibleIndices: number[] = [];
  const eligibleGrid: GridPoint[] = [];
  comparison.grid.forEach((gp, idx) => {
    if (gp.kind === 'baseline' || gp.kind === 'week_close') {
      eligibleIndices.push(idx);
      eligibleGrid.push(gp);
    }
  });

  // Scan from baseline until any selected series hits nav === null
  const commonEligiblePositions: number[] = [];
  let truncatedByMissingData = false;
  for (let pos = 0; pos < eligibleIndices.length; pos++) {
    const gridIdx = eligibleIndices[pos];
    const allPresent = selectedList.every((s) => {
      const pt = s.points[gridIdx];
      return pt && typeof pt.nav === 'number' && Number.isFinite(pt.nav) && pt.nav > 0;
    });
    if (!allPresent) {
      truncatedByMissingData = true;
      break;
    }
    commonEligiblePositions.push(gridIdx);
  }

  const commonDates = commonEligiblePositions.map((idx) => comparison.grid[idx].date);
  const hasComparableWeek = commonDates.length >= 2;
  const startDate = commonDates.length > 0 ? commonDates[0] : null;
  const endDate = commonDates.length > 0 ? commonDates[commonDates.length - 1] : null;

  const computeSeriesMetrics = (series: ComparisonSeries): SeriesWindowMetrics => {
    const navs = commonEligiblePositions.map((idx) => series.points[idx].nav as number);
    const baseNav = navs[0] ?? 1;
    const returns = navs.map((n) => n / baseNav - 1);

    let cumulativeReturn: number | null = null;
    let maxWeeklyDrawdown: number | null = null;

    if (hasComparableWeek) {
      const lastNav = navs[navs.length - 1];
      cumulativeReturn = lastNav / baseNav - 1;

      let peak = navs[0];
      let maxDd = 0;
      for (const n of navs) {
        if (n > peak) peak = n;
        const dd = 1 - n / peak;
        if (dd > maxDd) maxDd = dd;
      }
      maxWeeklyDrawdown = Math.max(0, maxDd);
    }

    // Own latest available non-null complete-week date (contiguous from baseline)
    let ownLatestDate: string | null = null;
    let firstMissingDate: string | null = null;
    let firstMissingReason: string | null = null;
    for (const gridIdx of eligibleIndices) {
      const pt: SeriesPoint | undefined = series.points[gridIdx];
      if (pt && typeof pt.nav === 'number' && Number.isFinite(pt.nav) && pt.nav > 0) {
        ownLatestDate = pt.date;
      } else {
        firstMissingDate = pt?.date ?? comparison.grid[gridIdx].date;
        firstMissingReason = pt?.missing_reason ?? '该周暂无数据';
        break;
      }
    }

    return {
      series,
      cumulativeReturn,
      maxWeeklyDrawdown,
      returns,
      ownLatestDate,
      firstMissingDate,
      firstMissingReason,
    };
  };

  const benchmark = computeSeriesMetrics(benchmarkSeries);
  const compared = computeSeriesMetrics(comparedSeries);
  const reference = referenceSeries ? computeSeriesMetrics(referenceSeries) : null;
  const allSelected = reference ? [benchmark, compared, reference] : [benchmark, compared];

  const spread =
    hasComparableWeek &&
    compared.cumulativeReturn !== null &&
    benchmark.cumulativeReturn !== null
      ? compared.cumulativeReturn - benchmark.cumulativeReturn
      : null;

  const returnBases = new Set(allSelected.map((m) => m.series.method.return_basis));
  const hasReturnBasisMismatch =
    returnBases.has('index_price_return') &&
    (returnBases.has('account_total_return') || returnBases.has('index_total_return'));

  const ratios = allSelected
    .map((m) => m.series.method.initial_stock_ratio)
    .filter((r): r is number => r !== null);
  const hasExposureDifference =
    ratios.length >= 2 && Math.max(...ratios) - Math.min(...ratios) >= 0.15;

  return {
    benchmark,
    compared,
    reference,
    allSelected,
    commonDates,
    hasComparableWeek,
    startDate,
    endDate,
    spread,
    truncatedByMissingData,
    hasReturnBasisMismatch,
    hasExposureDifference,
  };
}

/**
 * Generates ergonomic 1-tap strategy comparison presets tailored to the series available.
 */
export function buildQuickPresets(comparison: ComparisonItem): QuickPreset[] {
  const presets: QuickPreset[] = [];
  const defaultBench = comparison.default_series_ids[0];
  const defaultComp = comparison.default_series_ids[1];
  const defaultRef = comparison.default_series_ids[2] ?? null;

  const findSeries = (pred: (s: ComparisonSeries) => boolean) => comparison.series.find(pred);
  const adoptedSeries =
    findSeries((s) => s.id === defaultComp) ??
    findSeries((s) => s.kind === 'simulation' && s.name.includes('采用')) ??
    comparison.series[1] ??
    comparison.series[0];
  const submittedSeries =
    findSeries((s) => s.id === defaultBench) ??
    findSeries((s) => s.kind === 'simulation' && s.name.includes('送筛')) ??
    comparison.series[0];
  const cashSeries = findSeries(
    (s) => s.kind === 'simulation' && (s.name.includes('留现金') || s.id.includes('cash'))
  );
  const budgetIndex = findSeries((s) => s.kind === 'budget_index');
  const marketIndex = findSeries((s) => s.kind === 'market_index');
  const actualSeries = findSeries((s) => s.kind === 'actual');

  // Preset 1: Default screening comparison (Adopted vs Submitted)
  if (submittedSeries && adoptedSeries && submittedSeries.id !== adoptedSeries.id) {
    presets.push({
      id: 'default-screen',
      label: '采用 vs 送筛',
      benchmarkId: submittedSeries.id,
      comparedId: adoptedSeries.id,
      referenceId: defaultRef,
    });
  }

  // Preset 2: Adopted vs Same-budget index
  if (adoptedSeries && budgetIndex) {
    presets.push({
      id: 'adopted-vs-budget-index',
      label: '采用 vs 同预算指数',
      benchmarkId: budgetIndex.id,
      comparedId: adoptedSeries.id,
      referenceId: null,
    });
  }

  // Preset 3: Adopted vs Raw market index
  if (adoptedSeries && marketIndex) {
    presets.push({
      id: 'adopted-vs-market-index',
      label: '采用 vs 原始指数',
      benchmarkId: marketIndex.id,
      comparedId: adoptedSeries.id,
      referenceId: null,
    });
  }

  // Preset 4: Cash-retained vs Adopted (if available)
  if (cashSeries && adoptedSeries && cashSeries.id !== adoptedSeries.id) {
    presets.push({
      id: 'cash-vs-adopted',
      label: '留现金 vs 采用',
      benchmarkId: adoptedSeries.id,
      comparedId: cashSeries.id,
      referenceId: null,
    });
  }

  // Preset 5: Actual vs Adopted (when actual series exists in real bundles)
  if (actualSeries && adoptedSeries && actualSeries.id !== adoptedSeries.id) {
    presets.push({
      id: 'actual-vs-adopted',
      label: '实盘 vs 采用模拟',
      benchmarkId: adoptedSeries.id,
      comparedId: actualSeries.id,
      referenceId: null,
    });
  }

  return presets;
}

/**
 * Formats decimal return as percentage string, e.g. 0.04 -> "+4.00%", -0.015 -> "-1.50%".
 */
export function formatPercent(value: number | null, options?: { signed?: boolean; digits?: number }): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const digits = options?.digits ?? 2;
  const pct = value * 100;
  const absFormatted = Math.abs(pct).toFixed(digits);
  if (Math.abs(pct) < 1e-9) {
    return options?.signed ? `0.${'0'.repeat(digits)}%` : `0.${'0'.repeat(digits)}%`;
  }
  if (pct > 0) {
    return options?.signed ? `+${absFormatted}%` : `${absFormatted}%`;
  }
  return `-${absFormatted}%`;
}

/**
 * Formats return spread number only (without unit), e.g. 0.01 -> "+1.00".
 */
export function formatSpreadNumber(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const pp = value * 100;
  const absFormatted = Math.abs(pp).toFixed(digits);
  if (Math.abs(pp) < 1e-9) return `0.${'0'.repeat(digits)}`;
  return `${pp > 0 ? '+' : '-'}${absFormatted}`;
}

/**
 * Formats return spread in percentage points ("个百分点"), e.g. 0.01 -> "+1.00 个百分点".
 */
export function formatSpreadPP(value: number | null, digits = 2): string {
  const num = formatSpreadNumber(value, digits);
  return num === '—' ? '—' : `${num} 个百分点`;
}

/**
 * Shortens YYYY-MM-DD to MM-DD for compact chart labels.
 */
export function formatShortDate(isoDate: string): string {
  return isoDate.length >= 10 ? isoDate.slice(5, 10) : isoDate;
}

export function formatRatioPercent(ratio: number | null, precision?: 'exact' | 'approximate' | 'unknown'): string {
  if (ratio === null || !Number.isFinite(ratio)) return '未提供';
  const raw = ratio * 100;
  const pct = raw
    .toFixed(raw >= 10 ? 1 : 2)
    .replace(/\.0+$/, '')
    .replace(/(\.\d)0$/, '$1');
  if (precision === 'approximate') return `约 ${pct}%`;
  if (precision === 'unknown') return `${pct}%（精度未知）`;
  return `${pct}%`;
}
