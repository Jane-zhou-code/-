import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronUp, ExternalLink, Info } from 'lucide-react';
import type { BacktestBundle, ComparisonItem, ComparisonSeries } from '../types/protocol';
import {
  buildQuickPresets,
  computeCommonWindow,
  formatPercent,
  formatRatioPercent,
  formatSpreadNumber,
} from '../core/analytics';
import { WeeklyChart } from './WeeklyChart';

export interface SeriesSelection {
  benchmarkId: string;
  comparedId: string;
  referenceId: string | null;
}

interface CompareViewProps {
  bundle: BacktestBundle;
  selectedAccountId: string;
  onSelectAccount: (accountId: string) => void;
  selectedComparisonId: string;
  onSelectComparison: (comparisonId: string) => void;
  seriesSelectionsByKey: Record<string, SeriesSelection>;
  onChangeSeriesSelection: (comparisonId: string, next: SeriesSelection) => void;
}

const RETURN_BASIS_LABELS: Record<string, string> = {
  account_total_return: '账户含息总收益',
  index_total_return: '全收益指数（含息再投资）',
  index_price_return: '价格指数（不含股息）',
};

const SERIES_KIND_LABELS: Record<string, string> = {
  simulation: '模拟组合',
  actual: '实际账户',
  market_index: '满仓指数',
  budget_index: '指数＋现金',
};

// Display aliases only: preserve imported values, identifiers, methods and backups.
function withReadableIndexNames(comparison: ComparisonItem): ComparisonItem {
  return {
    ...comparison,
    series: comparison.series.map((series) => {
      if (series.kind === 'market_index') {
        return { ...series, name: `${series.name.replace(/^(沪深300|中证500)全收益(?:指数)?$/, '$1').trim()}（满仓）` };
      }
      if (series.kind !== 'budget_index') return series;
      // Require a unique index sharing a source; never infer it from the account name.
      const matches = comparison.series.filter((candidate) =>
        candidate.kind === 'market_index' &&
        candidate.source_ids.some((id) => series.source_ids.includes(id))
      );
      const indexName = matches.length === 1
        ? matches[0].name.replace(/^(沪深300|中证500)全收益(?:指数)?$/, '$1').trim()
        : '指数';
      return { ...series, name: `同仓位买${indexName}` };
    }),
  };
}

export const CompareView: React.FC<CompareViewProps> = ({
  bundle,
  selectedAccountId,
  onSelectAccount,
  selectedComparisonId,
  onSelectComparison,
  seriesSelectionsByKey,
  onChangeSeriesSelection,
}) => {
  const accountComparisons = useMemo(
    () => bundle.comparisons.filter((c) => c.account_id === selectedAccountId),
    [bundle.comparisons, selectedAccountId]
  );

  const activeComparison: ComparisonItem | undefined = useMemo(
    () => {
      const comparison = accountComparisons.find((c) => c.id === selectedComparisonId) ??
        accountComparisons[0] ?? bundle.comparisons[0];
      return comparison ? withReadableIndexNames(comparison) : undefined;
    },
    [accountComparisons, selectedComparisonId, bundle.comparisons]
  );

  const [showMethod, setShowMethod] = useState<boolean>(false);

  const handleSelectComparison = (compId: string) => {
    onSelectComparison(compId);
  };

  const handleSelectAccount = (accId: string) => {
    onSelectAccount(accId);
    const firstComp = bundle.comparisons.find((c) => c.account_id === accId);
    if (firstComp) {
      onSelectComparison(firstComp.id);
    }
  };

  const savedSelection = activeComparison
    ? seriesSelectionsByKey[`${bundle.dataset_id}::${activeComparison.id}`]
    : undefined;

  const seriesIdSet = useMemo(
    () => new Set(activeComparison ? activeComparison.series.map((s) => s.id) : []),
    [activeComparison]
  );

  const effectiveBenchId = activeComparison
    ? savedSelection?.benchmarkId && seriesIdSet.has(savedSelection.benchmarkId)
      ? savedSelection.benchmarkId
      : activeComparison.default_series_ids[0]
    : '';

  const effectiveCompId = activeComparison
    ? savedSelection?.comparedId && seriesIdSet.has(savedSelection.comparedId)
      ? savedSelection.comparedId
      : activeComparison.default_series_ids[1]
    : '';

  const effectiveRefId = activeComparison
    ? savedSelection !== undefined
      ? savedSelection.referenceId &&
        seriesIdSet.has(savedSelection.referenceId) &&
        savedSelection.referenceId !== effectiveBenchId &&
        savedSelection.referenceId !== effectiveCompId
        ? savedSelection.referenceId
        : null
      : activeComparison.default_series_ids[2] ?? null
    : null;

  const updateSelection = (next: SeriesSelection) => {
    if (!activeComparison) return;
    onChangeSeriesSelection(activeComparison.id, next);
  };

  const analysis = useMemo(
    () =>
      activeComparison
        ? computeCommonWindow(activeComparison, effectiveBenchId, effectiveCompId, effectiveRefId)
        : null,
    [activeComparison, effectiveBenchId, effectiveCompId, effectiveRefId]
  );

  const presets = useMemo(
    () => (activeComparison ? buildQuickPresets(activeComparison) : []),
    [activeComparison]
  );

  const latestHolding = useMemo(() => {
    const list = bundle.holdings_snapshots
      .filter((h) => h.account_id === selectedAccountId)
      .sort((a, b) => (a.as_of < b.as_of ? 1 : -1));
    return list[0] ?? null;
  }, [bundle.holdings_snapshots, selectedAccountId]);

  const sourceById = useMemo(
    () => new Map(bundle.sources.map((s) => [s.id, s])),
    [bundle.sources]
  );

  if (!activeComparison || !analysis) {
    return (
      <div className="rounded-2xl border border-[#E5E8EE] bg-white p-6 text-center text-sm text-[#6B7280]">
        当前数据包暂无可展示的策略对比。
      </div>
    );
  }

  const activeBatch = activeComparison.batch_id
    ? bundle.batches.find((b) => b.id === activeComparison.batch_id) ?? null
    : null;

  const handleSwap = () => {
    updateSelection({
      benchmarkId: effectiveCompId,
      comparedId: effectiveBenchId,
      referenceId: effectiveRefId,
    });
  };

  const handleChangeCompared = (nextId: string) => {
    const nextBench = nextId === effectiveBenchId ? effectiveCompId : effectiveBenchId;
    const nextRef = nextId === effectiveRefId || nextBench === effectiveRefId ? null : effectiveRefId;
    updateSelection({
      benchmarkId: nextBench,
      comparedId: nextId,
      referenceId: nextRef,
    });
  };

  const handleChangeBenchmark = (nextId: string) => {
    const nextComp = nextId === effectiveCompId ? effectiveBenchId : effectiveCompId;
    const nextRef = nextId === effectiveRefId || nextComp === effectiveRefId ? null : effectiveRefId;
    updateSelection({
      benchmarkId: nextId,
      comparedId: nextComp,
      referenceId: nextRef,
    });
  };

  const handleChangeReference = (nextRef: string | null) => {
    updateSelection({
      benchmarkId: effectiveBenchId,
      comparedId: effectiveCompId,
      referenceId: nextRef,
    });
  };

  const spreadDirection =
    analysis.spread === null
      ? null
      : analysis.spread > 1e-9
      ? '领先'
      : analysis.spread < -1e-9
      ? '落后'
      : '持平';

  const spreadColorClass =
    analysis.spread === null
      ? 'text-[#111827]'
      : analysis.spread > 1e-9
      ? 'text-[#B91C1C]'
      : analysis.spread < -1e-9
      ? 'text-[#047857]'
      : 'text-[#111827]';

  // Identify any series that caused the common window to stop earlier
  const slowerSeriesNotices = analysis.allSelected.filter(
    (m) => m.firstMissingDate !== null && analysis.truncatedByMissingData
  );

  const selectedSourceIds = Array.from(
    new Set(analysis.allSelected.flatMap((m) => m.series.source_ids))
  );

  return (
    <div className="min-w-0 space-y-4">
      {/* Account & Batch Compact Switcher */}
      <section aria-label="账户与批次切换" className="min-w-0 space-y-2.5">
        <div className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
          {bundle.accounts.map((acc) => {
            const active = acc.id === selectedAccountId;
            return (
              <button
                key={acc.id}
                type="button"
                onClick={() => handleSelectAccount(acc.id)}
                className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-xl px-4 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#111827] text-white'
                    : 'border border-[#E5E8EE] bg-white text-[#374151] hover:bg-[#F3F5F8]'
                }`}
              >
                {acc.name}
              </button>
            );
          })}
        </div>

        {/* Batch / Continuous Account selector + quiet context metadata */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
          {accountComparisons.length > 1 ? (
            <div className="flex max-w-full items-center gap-1.5 overflow-x-auto">
              {accountComparisons.map((comp) => {
                const active = comp.id === activeComparison.id;
                const label = comp.batch_id === null ? `连续账户 · ${comp.name}` : comp.name;
                return (
                  <button
                    key={comp.id}
                    type="button"
                    onClick={() => handleSelectComparison(comp.id)}
                    className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#1D4ED8]/10 text-[#1D4ED8]'
                        : 'text-[#4B5563] hover:bg-[#EEF0F4]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-medium text-[#374151]">
                {activeComparison.batch_id === null ? '连续账户' : activeBatch?.name ?? activeComparison.name}
              </span>
              {activeBatch && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{activeBatch.status === 'active' ? '进行中' : '已结束'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-num">
                    {activeBatch.members.length} 候选 / {activeBatch.members.filter((m) => m.adopted === true).length} 采用
                  </span>
                </>
              )}
              {latestHolding && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    仓位快照 {latestHolding.as_of}（{formatRatioPercent(latestHolding.stock_ratio, latestHolding.precision)}）
                  </span>
                </>
              )}
            </div>
          )}
        </div>
        {/* Mobile Above-the-Fold 1-Tap Quick Compare Presets */}
        {presets.length > 0 && (
          <div className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5 lg:hidden" aria-label="快捷策略对比">
            {presets.map((preset) => {
              const isActive =
                effectiveBenchId === preset.benchmarkId &&
                effectiveCompId === preset.comparedId &&
                effectiveRefId === preset.referenceId;
              return (
                <button
                  key={`m-${preset.id}`}
                  type="button"
                  onClick={() =>
                    updateSelection({
                      benchmarkId: preset.benchmarkId,
                      comparedId: preset.comparedId,
                      referenceId: preset.referenceId,
                    })
                  }
                  className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-xl px-3.5 text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-[#1D4ED8] text-white'
                      : 'border border-[#E5E8EE] bg-white text-[#374151] hover:bg-[#F3F5F8]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Main Responsive Grid: Desktop 2-col (Chart left, Controls & Metrics right), Mobile single-col */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        {/* Left/Top Focal Anchor: Common Window + Hero Spread + Chart */}
        <div className="min-w-0 space-y-4 lg:col-span-7">
          {/* Focal Anchor: Strategy Difference Hero Card */}
          <section
            aria-label="核心策略差异"
            data-testid="strategy-hero-card"
            className="min-w-0 rounded-2xl border border-[#E5E8EE] bg-white p-4 sm:p-5"
          >
            {/* Always-visible Common Window Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
              <span data-testid="common-window-label">
                共同观察区间：
                <span className="font-num font-medium text-[#111827]">
                  {analysis.hasComparableWeek
                    ? `${analysis.startDate} 至 ${analysis.endDate}`
                    : analysis.startDate
                    ? `${analysis.startDate}（暂无完整周）`
                    : '—'}
                </span>
              </span>
              {analysis.hasComparableWeek && (
                <span className="font-num">共 {analysis.commonDates.length - 1} 个完整周</span>
              )}
            </div>

            {/* Who-minus-Whom Spread Hero */}
            <div className="mt-3 border-t border-[#F0F2F5] pt-3">
              <p className="text-xs text-[#4B5563]" data-testid="spread-formula-label">
                <span className="font-medium text-[#1D4ED8]">{analysis.compared.series.name}</span>
                <span className="mx-1.5 text-[#9CA3AF]">减</span>
                <span className="font-medium text-[#374151]">{analysis.benchmark.series.name}</span>
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5" data-testid="spread-value">
                <span className={`font-num text-3xl font-bold tracking-tight ${spreadColorClass}`}>
                  {formatSpreadNumber(analysis.spread)}
                </span>
                {analysis.spread !== null && (
                  <span className={`text-sm font-semibold ${spreadColorClass}`}>
                    个百分点{spreadDirection ? ` · ${spreadDirection}` : ''}
                  </span>
                )}
              </div>
            </div>

            {/* Two-column (or 3-column) Strategy Metric Strip */}
            <div
              className={`mt-4 grid gap-3 border-t border-[#F0F2F5] pt-4 ${
                analysis.reference ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'
              }`}
            >
              <div className="min-w-0">
                <p className="truncate text-xs text-[#6B7280]">
                  对比 · {analysis.compared.series.name}
                </p>
                <p className="mt-1 font-num text-xl font-semibold text-[#111827]" data-testid="compared-return">
                  {formatPercent(analysis.compared.cumulativeReturn, { signed: true })}
                </p>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  周收盘最大回撤{' '}
                  <span className="font-num text-[#374151]" data-testid="compared-drawdown">
                    {formatPercent(analysis.compared.maxWeeklyDrawdown)}
                  </span>
                </p>
              </div>

              <div className="min-w-0">
                <p className="truncate text-xs text-[#6B7280]">
                  基准 · {analysis.benchmark.series.name}
                </p>
                <p className="mt-1 font-num text-xl font-semibold text-[#111827]" data-testid="benchmark-return">
                  {formatPercent(analysis.benchmark.cumulativeReturn, { signed: true })}
                </p>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  周收盘最大回撤{' '}
                  <span className="font-num text-[#374151]" data-testid="benchmark-drawdown">
                    {formatPercent(analysis.benchmark.maxWeeklyDrawdown)}
                  </span>
                </p>
              </div>

              {analysis.reference && (
                <div className="min-w-0">
                  <p className="truncate text-xs text-[#B45309]">
                    参考 · {analysis.reference.series.name}
                  </p>
                  <p className="mt-1 font-num text-xl font-semibold text-[#111827]">
                    {formatPercent(analysis.reference.cumulativeReturn, { signed: true })}
                  </p>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    周收盘最大回撤{' '}
                    <span className="font-num text-[#374151]">
                      {formatPercent(analysis.reference.maxWeeklyDrawdown)}
                    </span>
                  </p>
                </div>
              )}
            </div>

            {/* Concise Dynamic Window / Basis Notices (only shown when relevant) */}
            {(slowerSeriesNotices.length > 0 || analysis.hasReturnBasisMismatch || analysis.hasExposureDifference) && (
              <div className="mt-3.5 space-y-1.5 border-t border-[#F0F2F5] pt-3 text-xs leading-relaxed text-[#4B5563]">
                {slowerSeriesNotices.map((m) => (
                  <p key={m.series.id} className="text-[#9A3412]" data-testid="window-truncation-notice">
                    区间说明：{m.series.name} 自身最新截至 {m.ownLatestDate ?? '—'}（{m.firstMissingDate} 缺失：{m.firstMissingReason}），已自动按共同区间比较。
                  </p>
                ))}
                {analysis.hasReturnBasisMismatch && (
                  <p className="text-[#9A3412]">
                    口径提示：所选曲线包含不含股息的价格指数，与含息账户收益口径不同，差值仅供参考。
                  </p>
                )}
                {analysis.hasExposureDifference && (
                  <p className="text-[#6B7280]">
                    仓位提示：所选策略初始股票比例不同（如满仓原始指数 vs 部分现金组合），差异包含仓位影响，不全是选股能力。
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Touch Interactive Weekly Chart */}
          <WeeklyChart analysis={analysis} />
        </div>

        {/* Right/Bottom Controls: Quick Compare + Explicit Slots + Collapsible Method */}
        <div className="min-w-0 space-y-4 lg:col-span-5">
          {/* Quick Presets (Desktop) + Explicit Slot Pickers */}
          <section
            aria-label="策略选择"
            className="min-w-0 space-y-4 rounded-2xl border border-[#E5E8EE] bg-white p-4 sm:p-5"
          >
            {presets.length > 0 && (
              <div className="hidden lg:block">
                <h2 className="text-xs font-medium text-[#6B7280]">一键快捷对比</h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  {presets.map((preset) => {
                    const isActive =
                      effectiveBenchId === preset.benchmarkId &&
                      effectiveCompId === preset.comparedId &&
                      effectiveRefId === preset.referenceId;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          updateSelection({
                            benchmarkId: preset.benchmarkId,
                            comparedId: preset.comparedId,
                            referenceId: preset.referenceId,
                          })
                        }
                        className={`min-h-[44px] rounded-xl px-3.5 text-left text-xs font-medium transition-colors ${
                          isActive
                            ? 'bg-[#1D4ED8] text-white'
                            : 'border border-[#E5E8EE] bg-[#F7F8FA] text-[#374151] hover:bg-[#EEF0F4]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-3 lg:border-t lg:border-[#F0F2F5] lg:pt-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-medium text-[#6B7280]">自定义对比（对比对象 减 比较基准）</h2>
                <button
                  type="button"
                  onClick={handleSwap}
                  className="flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#1D4ED8] hover:bg-[#1D4ED8]/8"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>互换</span>
                </button>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label htmlFor="select-compared" className="mb-1 block text-xs text-[#4B5563]">
                    对比对象（实线 · 主线）
                  </label>
                  <select
                    id="select-compared"
                    value={effectiveCompId}
                    onChange={(e) => handleChangeCompared(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-sm text-[#111827] focus:border-[#1D4ED8] focus:outline-none"
                  >
                    {activeComparison.series.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}{s.kind !== 'market_index' && `（${SERIES_KIND_LABELS[s.kind] ?? s.kind}）`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="select-benchmark" className="mb-1 block text-xs text-[#4B5563]">
                    比较基准（虚线 · 减去谁）
                  </label>
                  <select
                    id="select-benchmark"
                    value={effectiveBenchId}
                    onChange={(e) => handleChangeBenchmark(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-sm text-[#111827] focus:border-[#1D4ED8] focus:outline-none"
                  >
                    {activeComparison.series.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}{s.kind !== 'market_index' && `（${SERIES_KIND_LABELS[s.kind] ?? s.kind}）`}
                      </option>
                    ))}
                  </select>
                </div>

                {activeComparison.series.length >= 3 && (
                  <div>
                    <label htmlFor="select-reference" className="mb-1 block text-xs text-[#4B5563]">
                      第 3 条背景参考线（点线 · 可选）
                    </label>
                    <select
                      id="select-reference"
                      value={effectiveRefId ?? ''}
                      onChange={(e) => handleChangeReference(e.target.value || null)}
                      className="min-h-[44px] w-full rounded-xl border border-[#D1D5DB] bg-white px-3 text-sm text-[#111827] focus:border-[#1D4ED8] focus:outline-none"
                    >
                      <option value="">不叠加第 3 条线（默认）</option>
                      {activeComparison.series
                        .filter((s) => s.id !== effectiveBenchId && s.id !== effectiveCompId)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Collapsible Calculation Methodology & Sources */}
          <section className="rounded-2xl border border-[#E5E8EE] bg-white">
            <button
              type="button"
              onClick={() => setShowMethod((v) => !v)}
              aria-expanded={showMethod}
              className="flex min-h-[52px] w-full items-center justify-between px-4 py-3 text-left sm:px-5"
            >
              <span className="flex items-center gap-2 text-sm font-medium text-[#111827]">
                <Info className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                <span>计算口径与资料来源</span>
              </span>
              {showMethod ? (
                <ChevronUp className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
              )}
            </button>

            {showMethod && (
              <div className="space-y-4 border-t border-[#F0F2F5] px-4 py-4 text-xs leading-relaxed text-[#4B5563] sm:px-5">
                {activeComparison.note && (
                  <p className="text-[#374151]">{activeComparison.note}</p>
                )}

                {analysis.allSelected.map(({ series }: { series: ComparisonSeries }) => (
                  <div key={series.id} className="space-y-1 border-t border-[#F0F2F5] pt-3 first:border-t-0 first:pt-0">
                    <p className="font-semibold text-[#111827]">
                      {series.name}
                      <span className="ml-2 font-normal text-[#6B7280]">
                        {SERIES_KIND_LABELS[series.kind] ?? series.kind}
                      </span>
                    </p>
                    <p>收益口径：{RETURN_BASIS_LABELS[series.method.return_basis] ?? series.method.return_basis}</p>
                    <p>
                      初始股票比例：
                      {series.method.initial_stock_ratio !== null
                        ? `${(series.method.initial_stock_ratio * 100).toFixed(1).replace(/\.0$/, '')}%`
                        : '未提供'}
                    </p>
                    <p>估值与交易：{series.method.valuation_rule}</p>
                    <p>权重规则：{series.method.weight_rule}</p>
                    <p>分红处理：{series.method.dividend_rule}</p>
                    <p>现金规则：{series.method.cash_rule}</p>
                    <p>费用假设：{series.method.fee_rule}</p>
                    <p>调仓规则：{series.method.rebalance_rule}</p>
                    {series.method.note && <p className="text-[#6B7280]">补充说明：{series.method.note}</p>}
                  </div>
                ))}

                {selectedSourceIds.length > 0 && (
                  <div className="space-y-1.5 border-t border-[#F0F2F5] pt-3">
                    <p className="font-semibold text-[#111827]">资料来源</p>
                    {selectedSourceIds.map((sid) => {
                      const src = sourceById.get(sid);
                      if (!src) return null;
                      return (
                        <div key={sid} className="text-[#4B5563]">
                          <p>
                            {src.title}
                            {src.as_of && <span className="font-num text-[#6B7280]"> · 截至 {src.as_of}</span>}
                          </p>
                          {src.note && <p className="text-[#6B7280]">{src.note}</p>}
                          {src.url && src.url.startsWith('https://') && (
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-0.5 inline-flex items-center gap-1 text-[#1D4ED8] underline-offset-2 hover:underline"
                            >
                              <span>打开来源链接</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
