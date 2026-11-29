import React, { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, MessageSquareText, Search, Trash2 } from 'lucide-react';
import type { BacktestBundle, BatchMember, HoldingPosition, LocalNote } from '../types/protocol';
import { formatRatioPercent } from '../core/analytics';

interface PoolViewProps {
  bundle: BacktestBundle;
  notes: LocalNote[];
  selectedAccountId: string;
  onSelectAccount: (accountId: string) => void;
  selectedBatchId: string;
  onSelectBatch: (batchId: string) => void;
  onSaveNote: (note: LocalNote) => Promise<void>;
  onDeleteNote: (datasetId: string, noteId: string) => Promise<void>;
}

type PoolFilter = 'all' | 'adopted' | 'not_adopted' | 'unconfirmed';

const RESEARCH_LABELS: Record<string, string> = {
  keep: '研究保留',
  remove: '研究剔除',
  watch: '研究观察',
  unknown: '未记录',
};

const PRECISION_LABELS: Record<string, string> = {
  exact: '精确',
  approximate: '约数/估计',
  unknown: '精度未知',
};

const BASIS_LABELS: Record<string, string> = {
  user_reported: '用户提供',
  account_export: '账户导出',
};

export const PoolView: React.FC<PoolViewProps> = ({
  bundle,
  notes,
  selectedAccountId,
  onSelectAccount,
  selectedBatchId,
  onSelectBatch,
  onSaveNote,
  onDeleteNote,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PoolFilter>('all');
  const [selectedSecurityId, setSelectedSecurityId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const savedScrollY = useRef<number>(0);

  const accountBatches = useMemo(
    () => bundle.batches.filter((b) => b.account_id === selectedAccountId),
    [bundle.batches, selectedAccountId]
  );

  const activeBatch = useMemo(
    () => accountBatches.find((b) => b.id === selectedBatchId) ?? accountBatches[0] ?? bundle.batches[0],
    [accountBatches, selectedBatchId, bundle.batches]
  );

  const securityById = useMemo(
    () => new Map(bundle.securities.map((s) => [s.id, s])),
    [bundle.securities]
  );

  const latestHolding = useMemo(() => {
    const list = bundle.holdings_snapshots
      .filter((h) => h.account_id === selectedAccountId)
      .sort((a, b) => (a.as_of < b.as_of ? 1 : -1));
    return list[0] ?? null;
  }, [bundle.holdings_snapshots, selectedAccountId]);

  const positionBySecId = useMemo(() => {
    const m = new Map<string, HoldingPosition>();
    if (latestHolding) {
      for (const pos of latestHolding.positions) m.set(pos.security_id, pos);
    }
    return m;
  }, [latestHolding]);

  const notesByStockKey = useMemo(() => {
    const m = new Map<string, LocalNote[]>();
    for (const n of notes) {
      if (n.dataset_id !== bundle.dataset_id) continue;
      if (n.batch_id === activeBatch?.id && n.security_id) {
        const arr = m.get(n.security_id) ?? [];
        arr.push(n);
        m.set(n.security_id, arr);
      }
    }
    return m;
  }, [notes, bundle.dataset_id, activeBatch?.id]);

  const counts = useMemo(() => {
    const members = activeBatch?.members ?? [];
    return {
      all: members.length,
      adopted: members.filter((m) => m.adopted === true).length,
      not_adopted: members.filter((m) => m.adopted === false).length,
      unconfirmed: members.filter((m) => m.adopted === null).length,
    };
  }, [activeBatch]);

  const filteredMembers = useMemo(() => {
    if (!activeBatch) return [];
    const q = query.trim().toLowerCase();
    return activeBatch.members.filter((m) => {
      if (filter === 'adopted' && m.adopted !== true) return false;
      if (filter === 'not_adopted' && m.adopted !== false) return false;
      if (filter === 'unconfirmed' && m.adopted !== null) return false;
      if (!q) return true;
      const sec = securityById.get(m.security_id);
      return (
        (sec?.name.toLowerCase().includes(q) ?? false) ||
        (sec?.code.toLowerCase().includes(q) ?? false)
      );
    });
  }, [activeBatch, filter, query, securityById]);

  const openStock = (secId: string) => {
    savedScrollY.current = window.scrollY;
    setSelectedSecurityId(secId);
    setNoteDraft('');
    setEditingNoteId(null);
    window.scrollTo({ top: 0 });
  };

  const closeStock = () => {
    setSelectedSecurityId(null);
    setNoteDraft('');
    setEditingNoteId(null);
    requestAnimationFrame(() => {
      window.scrollTo({ top: savedScrollY.current });
    });
  };

  const handleSaveTextNote = async (secId: string) => {
    if (!activeBatch || !noteDraft.trim() || savingNote) return;
    setSavingNote(true);
    try {
      const now = new Date().toISOString();
      const existing = editingNoteId
        ? notes.find((n) => n.dataset_id === bundle.dataset_id && n.id === editingNoteId)
        : undefined;
      const note: LocalNote = {
        id: existing?.id ?? `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        dataset_id: bundle.dataset_id,
        account_id: activeBatch.account_id,
        batch_id: activeBatch.id,
        security_id: secId,
        kind: 'supplement',
        decision: null,
        text: noteDraft.trim(),
        created_at: existing?.created_at ?? now,
        updated_at: now,
      };
      await onSaveNote(note);
      setNoteDraft('');
      setEditingNoteId(null);
    } finally {
      setSavingNote(false);
    }
  };

  const renderDetailPanel = (member: BatchMember) => {
    const sec = securityById.get(member.security_id);
    const pos = positionBySecId.get(member.security_id) ?? null;
    const stockNotes = (notesByStockKey.get(member.security_id) ?? []).sort((a, b) =>
      a.updated_at < b.updated_at ? 1 : -1
    );

    const adoptedLabel =
      member.adopted === true ? '最终已采用' : member.adopted === false ? '最终未采用' : '最终未确认';

    return (
      <div className="space-y-4 rounded-2xl border border-[#E5E8EE] bg-white p-4 sm:p-5" data-testid="stock-detail-panel">
        <div className="flex items-start justify-between gap-3 border-b border-[#F0F2F5] pb-3.5">
          <div>
            <button
              type="button"
              onClick={closeStock}
              className="mb-2 inline-flex min-h-[40px] items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline lg:hidden"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>返回名单</span>
            </button>
            <h2 className="text-lg font-semibold text-[#111827]">{sec?.name ?? member.security_id}</h2>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              <span className="font-num">{sec?.code ?? '—'}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{activeBatch?.name}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-medium text-[#111827]">{adoptedLabel}</span>
            </p>
          </div>
        </div>

        {/* Research vs User Decision */}
        <div className="space-y-3 text-sm">
          <div className="space-y-1">
            <p className="text-xs text-[#6B7280]">
              研究意见 · <span className="font-medium text-[#111827]">{RESEARCH_LABELS[member.research_decision]}</span>
              {member.research_recorded_at && (
                <span className="font-num"> · {member.research_recorded_at}</span>
              )}
            </p>
            <p className="leading-relaxed text-[#374151]">
              {member.research_reason ?? '未记录'}
            </p>
          </div>

          <div className="space-y-1 border-t border-[#F0F2F5] pt-3">
            <p className="text-xs text-[#6B7280]">
              本批采用决定 · <span className="font-medium text-[#111827]">{adoptedLabel}</span>
              {member.user_decided_at && (
                <span className="font-num"> · {member.user_decided_at}</span>
              )}
            </p>
            <p className="leading-relaxed text-[#374151]">
              {member.user_decision_reason ?? '未记录'}
            </p>
          </div>
        </div>

        {/* Holdings Snapshot Info */}
        <div className="space-y-2 border-t border-[#F0F2F5] pt-3.5 text-xs text-[#4B5563]">
          <p className="font-semibold text-[#111827]">
            账户持仓快照
            {latestHolding && (
              <span className="ml-1.5 font-normal text-[#6B7280]">
                截至 {latestHolding.as_of} · {BASIS_LABELS[latestHolding.basis] ?? latestHolding.basis} ·{' '}
                {PRECISION_LABELS[latestHolding.precision] ?? latestHolding.precision}
              </span>
            )}
          </p>
          {!latestHolding ? (
            <p className="text-[#6B7280]">当前账户暂无持仓快照。</p>
          ) : !pos ? (
            <p className="text-[#6B7280]">该股票不在 {latestHolding.as_of} 的持仓快照中。</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#F7F8FA] p-3">
              <div>
                <p className="text-[#6B7280]">占账户权重</p>
                <p className="mt-0.5 font-num font-medium text-[#111827]">
                  {formatRatioPercent(pos.weight_ratio, pos.precision)}
                </p>
              </div>
              <div>
                <p className="text-[#6B7280]">股数</p>
                <p className="mt-0.5 font-num font-medium text-[#111827]">
                  {pos.shares !== null
                    ? `${pos.precision === 'approximate' ? '约 ' : ''}${pos.shares.toLocaleString()} 股`
                    : '未提供'}
                </p>
              </div>
              <div>
                <p className="text-[#6B7280]">参考市值</p>
                <p className="mt-0.5 font-num font-medium text-[#111827]">
                  {pos.market_value_cny !== null
                    ? `${pos.precision === 'approximate' ? '约 ' : ''}¥${pos.market_value_cny.toLocaleString()}`
                    : '未提供'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Lightweight Optional Local Text Notes */}
        <div className="space-y-3 border-t border-[#F0F2F5] pt-3.5">
          <div>
            <h3 className="text-xs font-semibold text-[#111827]">我的文字备注（可选）</h3>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              仅保存在本机，更新数据包不会覆盖，不影响历史结论和回测曲线。
            </p>
          </div>

          {stockNotes.length > 0 && (
            <ul className="space-y-2">
              {stockNotes.map((n) => (
                <li
                  key={n.id}
                  className="rounded-xl border border-[#E5E8EE] bg-[#F7F8FA] p-3 text-sm text-[#111827]"
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{n.text}</p>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs text-[#6B7280]">
                    <span className="font-num">
                      记录于{' '}
                      {(() => {
                        const d = new Date(n.updated_at);
                        if (Number.isNaN(d.getTime())) return n.updated_at.slice(0, 16).replace('T', ' ');
                        const pad2 = (v: number) => String(v).padStart(2, '0');
                        return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
                      })()}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(n.id);
                          setNoteDraft(n.text);
                        }}
                        className="min-h-[36px] px-2 text-xs font-medium text-[#1D4ED8] hover:underline"
                      >
                        修改
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteNote(bundle.dataset_id, n.id)}
                        aria-label="删除这条备注"
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#FEE2E2] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="space-y-2">
            <label htmlFor="stock-note-input" className="sr-only">
              添加或编辑文字备注
            </label>
            <textarea
              id="stock-note-input"
              rows={3}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="随手记下选择理由或观察想法…"
              className="w-full rounded-xl border border-[#D1D5DB] bg-white p-3 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#1D4ED8] focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!noteDraft.trim() || savingNote}
                onClick={() => void handleSaveTextNote(member.security_id)}
                className="min-h-[44px] flex-1 rounded-xl bg-[#111827] px-4 text-sm font-medium text-white hover:bg-[#1F2937] disabled:opacity-40"
              >
                {savingNote ? '保存中…' : editingNoteId ? '保存修改' : '保存备注'}
              </button>
              {editingNoteId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingNoteId(null);
                    setNoteDraft('');
                  }}
                  className="min-h-[44px] rounded-xl border border-[#D1D5DB] px-4 text-sm font-medium text-[#374151]"
                >
                  取消
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const selectedMember =
    selectedSecurityId && activeBatch
      ? activeBatch.members.find((m) => m.security_id === selectedSecurityId) ?? null
      : null;

  return (
    <div className="space-y-4">
      {/* Account & Batch switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {bundle.accounts.map((acc) => {
            const active = acc.id === selectedAccountId;
            return (
              <button
                key={acc.id}
                type="button"
                onClick={() => {
                  onSelectAccount(acc.id);
                  const firstBatch = bundle.batches.find((b) => b.account_id === acc.id);
                  if (firstBatch) onSelectBatch(firstBatch.id);
                  setSelectedSecurityId(null);
                }}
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

        {accountBatches.length > 1 && (
          <select
            aria-label="切换批次"
            value={activeBatch?.id ?? ''}
            onChange={(e) => {
              onSelectBatch(e.target.value);
              setSelectedSecurityId(null);
            }}
            className="min-h-[44px] rounded-xl border border-[#D1D5DB] bg-white px-3 text-sm text-[#111827]"
          >
            {accountBatches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Mobile detail-only screen vs Desktop 2-column master-detail */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        <div className={`min-w-0 space-y-3 lg:col-span-7 ${selectedMember ? 'hidden lg:block' : 'block'}`}>
          {/* Search + Filter */}
          <div className="space-y-2.5 rounded-2xl border border-[#E5E8EE] bg-white p-3.5 sm:p-4">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索股票名称或代码"
                aria-label="搜索股票名称或代码"
                className="min-h-[44px] w-full rounded-xl border border-[#E5E8EE] bg-[#F7F8FA] pl-9 pr-3 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#F3F5F8] p-1">
              {(
                [
                  { id: 'all', label: `全部 ${counts.all}` },
                  { id: 'adopted', label: `采用 ${counts.adopted}` },
                  { id: 'not_adopted', label: `未采 ${counts.not_adopted}` },
                  { id: 'unconfirmed', label: `待定 ${counts.unconfirmed}` },
                ] as { id: PoolFilter; label: string }[]
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`min-h-[38px] whitespace-nowrap rounded-lg px-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {latestHolding && (
              <p className="text-xs text-[#6B7280]">
                参考仓位快照：{latestHolding.as_of} · 总股票仓位{' '}
                <span className="font-num font-medium text-[#374151]">
                  {formatRatioPercent(latestHolding.stock_ratio, latestHolding.precision)}
                </span>
                （{PRECISION_LABELS[latestHolding.precision]}）
              </p>
            )}
          </div>

          {/* Stock List */}
          <div className="overflow-hidden rounded-2xl border border-[#E5E8EE] bg-white">
            {filteredMembers.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-[#6B7280]">没有符合条件的股票</p>
            ) : (
              <ul className="divide-y divide-[#F0F2F5]">
                {filteredMembers.map((m) => {
                  const sec = securityById.get(m.security_id);
                  const pos = positionBySecId.get(m.security_id);
                  const noteCount = notesByStockKey.get(m.security_id)?.length ?? 0;
                  const isSelected = selectedSecurityId === m.security_id;
                  const adoptedText =
                    m.adopted === true ? '已采用' : m.adopted === false ? '未采用' : '未确认';
                  return (
                    <li key={m.security_id}>
                      <button
                        type="button"
                        onClick={() => openStock(m.security_id)}
                        className={`flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                          isSelected ? 'bg-[#1D4ED8]/6' : 'hover:bg-[#F7F8FA]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-semibold text-[#111827]">
                              {sec?.name ?? m.security_id}
                            </span>
                            {noteCount > 0 && (
                              <span
                                className="inline-flex items-center gap-0.5 text-xs text-[#1D4ED8]"
                                aria-label={`有 ${noteCount} 条本机备注`}
                              >
                                <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="font-num">{noteCount}</span>
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[#6B7280]">
                            <span className="font-num">{sec?.code ?? '—'}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{RESEARCH_LABELS[m.research_decision]}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span
                              className={
                                m.adopted === true
                                  ? 'font-medium text-[#1D4ED8]'
                                  : m.adopted === false
                                  ? 'text-[#6B7280]'
                                  : 'text-[#B45309]'
                              }
                            >
                              {adoptedText}
                            </span>
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-num text-xs text-[#4B5563]">
                            {pos ? formatRatioPercent(pos.weight_ratio, pos.precision) : '—'}
                          </span>
                          <ChevronRight className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Right Detail Panel (always visible on desktop when selected; replaces list on mobile) */}
        <div className={`min-w-0 lg:col-span-5 ${selectedMember ? 'block' : 'hidden lg:block'}`}>
          {selectedMember ? (
            renderDetailPanel(selectedMember)
          ) : (
            <div className="rounded-2xl border border-[#E5E8EE] bg-white p-8 text-center text-sm text-[#6B7280]">
              点选左侧任意一只股票，查看研究理由、参考仓位并记录本机文字备注。
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
