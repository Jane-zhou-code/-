import React, { useEffect, useState } from 'react';
import type { CommonWindowAnalysis } from '../core/analytics';
import { formatPercent, formatShortDate, formatSpreadPP } from '../core/analytics';

interface WeeklyChartProps {
  analysis: CommonWindowAnalysis;
}

const LINE_STYLES = {
  compared: {
    stroke: '#1D4ED8',
    strokeWidth: 2.6,
    dashArray: undefined,
    legendLabel: '实线',
  },
  benchmark: {
    stroke: '#475569',
    strokeWidth: 2.1,
    dashArray: '6 4',
    legendLabel: '虚线',
  },
  reference: {
    stroke: '#B45309',
    strokeWidth: 2,
    dashArray: '2 4',
    legendLabel: '点线',
  },
};

export const WeeklyChart: React.FC<WeeklyChartProps> = ({ analysis }) => {
  const count = analysis.commonDates.length;
  const [selectedIdx, setSelectedIdx] = useState<number>(Math.max(0, count - 1));

  // Keep selected index synced to the latest week whenever the common window changes
  useEffect(() => {
    setSelectedIdx(Math.max(0, count - 1));
  }, [count, analysis.benchmark.series.id, analysis.compared.series.id, analysis.reference?.series.id]);

  if (!analysis.hasComparableWeek) {
    return (
      <div
        className="rounded-2xl border border-[#E5E8EE] bg-white px-5 py-10 text-center"
        data-testid="weekly-chart-empty"
      >
        <p className="text-base font-semibold text-[#111827]">暂无完整周可比</p>
        <p className="mt-1.5 text-sm text-[#6B7280]">
          当前所选策略仅有基点或尚无共同完整周，暂不绘制走势图。
        </p>
      </div>
    );
  }

  const safeIdx = Math.min(selectedIdx, count - 1);
  const activeDate = analysis.commonDates[safeIdx];

  const allValues: number[] = [0];
  for (const s of analysis.allSelected) {
    for (const v of s.returns) {
      if (Number.isFinite(v)) allValues.push(v);
    }
  }
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = Math.max(0.01, rawMax - rawMin);
  const pad = span * 0.18;
  const minVal = rawMin - pad;
  const maxVal = rawMax + pad;

  const width = 360;
  const height = 220;
  const padLeft = 48;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xFor = (idx: number) =>
    count <= 1 ? padLeft + plotW / 2 : padLeft + (idx / (count - 1)) * plotW;
  const yFor = (val: number) =>
    padTop + ((maxVal - val) / Math.max(1e-9, maxVal - minVal)) * plotH;

  const buildPath = (returns: number[]) =>
    returns
      .map((val, idx) => `${idx === 0 ? 'M' : 'L'} ${xFor(idx).toFixed(2)} ${yFor(val).toFixed(2)}`)
      .join(' ');

  // 4 clean Y-axis ticks
  const yTicks: number[] = [];
  for (let i = 0; i <= 3; i++) {
    yTicks.push(minVal + ((maxVal - minVal) * i) / 3);
  }

  // Show up to 5 evenly spaced X labels so narrow screens never overlap
  const xLabelIndices = new Set<number>([0, count - 1]);
  if (count <= 5) {
    for (let i = 0; i < count; i++) xLabelIndices.add(i);
  } else {
    const step = Math.ceil((count - 1) / 3);
    for (let i = step; i < count - 1; i += step) xLabelIndices.add(i);
  }

  const comparedValAtIdx = analysis.compared.returns[safeIdx] ?? 0;
  const benchmarkValAtIdx = analysis.benchmark.returns[safeIdx] ?? 0;
  const spreadAtIdx = safeIdx === 0 ? 0 : comparedValAtIdx - benchmarkValAtIdx;
  const referenceValAtIdx = analysis.reference ? (analysis.reference.returns[safeIdx] ?? 0) : null;

  const zeroY = yFor(0);
  const hitColW = count > 1 ? plotW / (count - 1) : plotW;

  return (
    <div className="min-w-0 rounded-2xl border border-[#E5E8EE] bg-white p-4 sm:p-5" data-testid="weekly-chart">
      {/* Tapped Week Readout Strip */}
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#F0F2F5] pb-3">
        <div className="min-w-0">
          <p className="text-xs text-[#6B7280]">
            {safeIdx === 0 ? '共同基点' : '点击曲线查看当周'}
            <span className="mx-1.5 text-[#CBD5E1]">·</span>
            <span className="font-num font-medium text-[#111827]" data-testid="chart-active-date">
              {activeDate}
            </span>
          </p>
          <p className="mt-1 break-words text-xs text-[#4B5563]">
            <span>{analysis.compared.series.name}</span>
            <span className="mx-1 text-[#9CA3AF]">减</span>
            <span>{analysis.benchmark.series.name}</span>
            <span className="mx-1.5 text-[#CBD5E1]">=</span>
            <span
              className={`font-num font-semibold ${
                spreadAtIdx > 1e-9
                  ? 'text-[#B91C1C]'
                  : spreadAtIdx < -1e-9
                  ? 'text-[#047857]'
                  : 'text-[#111827]'
              }`}
              data-testid="chart-active-spread"
            >
              {safeIdx === 0 ? '0.0 个百分点' : formatSpreadPP(spreadAtIdx)}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="flex items-center gap-1.5 text-[#111827]">
            <svg width="16" height="8" aria-hidden="true">
              <line x1="0" y1="4" x2="16" y2="4" stroke={LINE_STYLES.compared.stroke} strokeWidth="2.5" />
            </svg>
            <span className="font-num font-semibold text-[#1D4ED8]">
              {formatPercent(comparedValAtIdx, { signed: true })}
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-[#4B5563]">
            <svg width="16" height="8" aria-hidden="true">
              <line
                x1="0"
                y1="4"
                x2="16"
                y2="4"
                stroke={LINE_STYLES.benchmark.stroke}
                strokeWidth="2"
                strokeDasharray="4 3"
              />
            </svg>
            <span className="font-num font-medium">
              {formatPercent(benchmarkValAtIdx, { signed: true })}
            </span>
          </span>
          {analysis.reference && referenceValAtIdx !== null && (
            <span className="flex items-center gap-1.5 text-[#B45309]">
              <svg width="16" height="8" aria-hidden="true">
                <line
                  x1="0"
                  y1="4"
                  x2="16"
                  y2="4"
                  stroke={LINE_STYLES.reference.stroke}
                  strokeWidth="2"
                  strokeDasharray="2 3"
                />
              </svg>
              <span className="font-num font-medium">
                {formatPercent(referenceValAtIdx, { signed: true })}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Responsive Touch SVG */}
      <div className="relative min-w-0 w-full overflow-hidden select-none">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="block h-auto w-full max-w-full"
          role="img"
          aria-label={`周线累计收益对比图，共同区间 ${analysis.startDate} 至 ${analysis.endDate}`}
        >
          {/* Horizontal grid lines & Y-axis labels */}
          {yTicks.map((val, i) => {
            const y = yFor(val);
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#EEF0F4"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-[#6B7280] text-[10px]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {formatPercent(val, { signed: true, digits: 1 })}
                </text>
              </g>
            );
          })}

          {/* 0% Baseline horizontal guide */}
          {zeroY >= padTop && zeroY <= height - padBottom && (
            <line
              x1={padLeft}
              y1={zeroY}
              x2={width - padRight}
              y2={zeroY}
              stroke="#CBD5E1"
              strokeWidth="1.2"
            />
          )}

          {/* Active week vertical guide */}
          <line
            x1={xFor(safeIdx)}
            y1={padTop}
            x2={xFor(safeIdx)}
            y2={height - padBottom}
            stroke="#1D4ED8"
            strokeOpacity="0.25"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />

          {/* Optional 3rd Reference Line (dotted) */}
          {analysis.reference && (
            <path
              d={buildPath(analysis.reference.returns)}
              fill="none"
              stroke={LINE_STYLES.reference.stroke}
              strokeWidth={LINE_STYLES.reference.strokeWidth}
              strokeDasharray={LINE_STYLES.reference.dashArray}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Benchmark Line (dashed) */}
          <path
            d={buildPath(analysis.benchmark.returns)}
            fill="none"
            stroke={LINE_STYLES.benchmark.stroke}
            strokeWidth={LINE_STYLES.benchmark.strokeWidth}
            strokeDasharray={LINE_STYLES.benchmark.dashArray}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Compared Strategy Line (primary solid) */}
          <path
            d={buildPath(analysis.compared.returns)}
            fill="none"
            stroke={LINE_STYLES.compared.stroke}
            strokeWidth={LINE_STYLES.compared.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Data markers */}
          {analysis.commonDates.map((date, idx) => {
            const x = xFor(idx);
            const isSel = idx === safeIdx;
            const cyComp = yFor(analysis.compared.returns[idx]);
            const cyBench = yFor(analysis.benchmark.returns[idx]);
            const cyRef = analysis.reference ? yFor(analysis.reference.returns[idx]) : null;
            return (
              <g key={date}>
                {cyRef !== null && (
                  <rect
                    x={x - (isSel ? 3.8 : 2.5)}
                    y={cyRef - (isSel ? 3.8 : 2.5)}
                    width={isSel ? 7.6 : 5}
                    height={isSel ? 7.6 : 5}
                    transform={`rotate(45 ${x} ${cyRef})`}
                    fill={LINE_STYLES.reference.stroke}
                  />
                )}
                <circle
                  cx={x}
                  cy={cyBench}
                  r={isSel ? 4.5 : 3}
                  fill="#FFFFFF"
                  stroke={LINE_STYLES.benchmark.stroke}
                  strokeWidth={isSel ? 2.2 : 1.7}
                />
                <circle
                  cx={x}
                  cy={cyComp}
                  r={isSel ? 5 : 3.2}
                  fill={LINE_STYLES.compared.stroke}
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
              </g>
            );
          })}

          {/* X-axis dates */}
          {analysis.commonDates.map((date, idx) => {
            if (!xLabelIndices.has(idx)) return null;
            return (
              <text
                key={`lbl-${date}`}
                x={xFor(idx)}
                y={height - 10}
                textAnchor={idx === 0 ? 'start' : idx === count - 1 ? 'end' : 'middle'}
                className={`text-[10px] ${
                  idx === safeIdx ? 'fill-[#1D4ED8] font-semibold' : 'fill-[#6B7280]'
                }`}
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {formatShortDate(date)}
              </text>
            );
          })}

          {/* Touch-friendly invisible hit columns */}
          {analysis.commonDates.map((date, idx) => {
            const cx = xFor(idx);
            const rx = idx === 0 ? padLeft : cx - hitColW / 2;
            const rw =
              idx === 0 || idx === count - 1
                ? Math.max(24, hitColW / 2 + 8)
                : Math.max(24, hitColW);
            return (
              <rect
                key={`hit-${date}`}
                x={Math.max(padLeft - 8, rx)}
                y={padTop - 6}
                width={rw}
                height={plotH + 26}
                fill="transparent"
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-label={`查看 ${date} 当周收益`}
                onClick={() => setSelectedIdx(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedIdx(idx);
                  }
                }}
              />
            );
          })}
        </svg>
      </div>

      {/* Concise Week Selector Buttons for effortless thumb tap on phones */}
      <div className="mt-2 flex max-w-full items-center gap-1.5 overflow-x-auto pb-1">
        {analysis.commonDates.map((date, idx) => {
          const active = idx === safeIdx;
          return (
            <button
              key={`btn-${date}`}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-2.5 text-xs font-num transition-colors ${
                active
                  ? 'bg-[#1D4ED8] font-semibold text-white'
                  : 'bg-[#F3F5F8] text-[#4B5563] hover:bg-[#E5E8EE]'
              }`}
            >
              {idx === 0 ? `${formatShortDate(date)} 基点` : formatShortDate(date)}
            </button>
          );
        })}
      </div>

      {/* Explicit legend with line style + series name (not color-only) */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[#F0F2F5] pt-3 text-xs text-[#4B5563]">
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="8" aria-hidden="true">
            <line x1="0" y1="4" x2="18" y2="4" stroke={LINE_STYLES.compared.stroke} strokeWidth="2.5" />
          </svg>
          <span>
            对比：{analysis.compared.series.name}（{LINE_STYLES.compared.legendLabel}）
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="8" aria-hidden="true">
            <line
              x1="0"
              y1="4"
              x2="18"
              y2="4"
              stroke={LINE_STYLES.benchmark.stroke}
              strokeWidth="2"
              strokeDasharray="5 3"
            />
          </svg>
          <span>
            基准：{analysis.benchmark.series.name}（{LINE_STYLES.benchmark.legendLabel}）
          </span>
        </span>
        {analysis.reference && (
          <span className="inline-flex items-center gap-1.5">
            <svg width="18" height="8" aria-hidden="true">
              <line
                x1="0"
                y1="4"
                x2="18"
                y2="4"
                stroke={LINE_STYLES.reference.stroke}
                strokeWidth="2"
                strokeDasharray="2 3"
              />
            </svg>
            <span>
              参考：{analysis.reference.series.name}（{LINE_STYLES.reference.legendLabel}）
            </span>
          </span>
        )}
      </div>
    </div>
  );
};
