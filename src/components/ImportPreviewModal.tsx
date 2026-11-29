import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Download, X } from 'lucide-react';
import type { ValidationOutcome } from '../types/protocol';

interface ImportPreviewModalProps {
  outcome: ValidationOutcome;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
  onExportCurrentBeforeRestore?: () => void;
}

export const ImportPreviewModal: React.FC<ImportPreviewModalProps> = ({
  outcome,
  isBusy,
  onCancel,
  onConfirm,
  onExportCurrentBeforeRestore,
}) => {
  const [showTech, setShowTech] = useState(false);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="导入与恢复确认"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-safe shadow-xl sm:rounded-2xl sm:p-6">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#D1D5DB] sm:hidden" aria-hidden="true" />

        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold text-[#111827]">
            {!outcome.ok
              ? '无法导入该文件'
              : outcome.kind === 'backup'
              ? outcome.status === 'restore_overwrite'
                ? '确认用备份覆盖恢复'
                : '确认恢复备份'
              : outcome.status === 'identical'
              ? '已是当前版本'
              : outcome.status === 'new'
              ? '确认导入数据包'
              : '确认更新数据包'}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            aria-label="关闭弹窗"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#6B7280] hover:bg-[#F3F5F8] hover:text-[#111827] disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Error state */}
        {!outcome.ok && (
          <div className="mt-4 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" aria-hidden="true" />
              <p className="text-sm leading-relaxed text-[#7F1D1D]">{outcome.userMessage}</p>
            </div>

            {outcome.technicalDetails.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowTech((v) => !v)}
                  aria-expanded={showTech}
                  className="flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-[#4B5563] hover:text-[#111827]"
                >
                  {showTech ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  <span>查看技术明细（供 Mac 端排查）</span>
                </button>
                {showTech && (
                  <ul className="mt-1 space-y-1 rounded-xl bg-[#F7F8FA] p-3 font-num text-xs text-[#4B5563]">
                    {outcome.technicalDetails.map((d, i) => (
                      <li key={i} className="break-all">
                        • {d}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={onCancel}
              className="min-h-[48px] w-full rounded-xl bg-[#111827] text-sm font-medium text-white hover:bg-[#1F2937]"
            >
              知道了
            </button>
          </div>
        )}

        {/* Identical revision state */}
        {outcome.ok && outcome.kind === 'bundle' && outcome.status === 'identical' && (
          <div className="mt-4 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-[#E5E8EE] bg-[#F7F8FA] p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
              <div className="text-sm leading-relaxed text-[#374151]">
                <p>手机里已经是这份数据包（第 {outcome.bundle.revision} 版），内容完全一致，无需重复导入。</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[48px] w-full rounded-xl bg-[#111827] text-sm font-medium text-white hover:bg-[#1F2937]"
            >
              返回查看
            </button>
          </div>
        )}

        {/* New / Update Bundle Preview */}
        {outcome.ok && outcome.kind === 'bundle' && outcome.status !== 'identical' && (
          <div className="mt-4 space-y-4">
            <div className="space-y-2.5 rounded-xl border border-[#E5E8EE] bg-[#F7F8FA] p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6B7280]">数据性质</span>
                <span className="font-medium text-[#111827]">
                  {outcome.bundle.data_kind === 'demo' ? '虚构演示数据' : '个人数据（仅存本机）'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6B7280]">版本变化</span>
                <span className="font-num font-medium text-[#111827]">
                  {outcome.diff.isNewDataset
                    ? `首次导入 · 第 ${outcome.diff.newRevision} 版`
                    : `第 ${outcome.diff.previousRevision} 版 → 第 ${outcome.diff.newRevision} 版`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6B7280]">包含账户</span>
                <span className="text-right font-medium text-[#111827]">
                  {outcome.diff.accountNames.join('、')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6B7280]">规模概览</span>
                <span className="font-num text-[#111827]">
                  {outcome.diff.batchCount} 批次 · {outcome.diff.securityCount} 只候选（{outcome.diff.adoptedCount} 只采用）
                </span>
              </div>
              {outcome.diff.latestGridDate && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#6B7280]">最新完整周</span>
                  <span className="font-num font-medium text-[#111827]">{outcome.diff.latestGridDate}</span>
                </div>
              )}
              {!outcome.diff.isNewDataset && (
                <div className="border-t border-[#E5E8EE] pt-2.5 text-xs text-[#4B5563]">
                  本次变更：新增 {outcome.diff.addedWeeks} 周
                  {outcome.diff.modifiedHistoryPoints > 0 && ` · 更正 ${outcome.diff.modifiedHistoryPoints} 个历史净值点`}
                  {outcome.diff.modifiedMemberRecords > 0 && ` · 更新 ${outcome.diff.modifiedMemberRecords} 条股票记录`}
                  {outcome.diff.methodNoteOnlyChangesCount > 0 &&
                    ` · 补充说明文字微调 ${outcome.diff.methodNoteOnlyChangesCount} 条`}
                  。你在手机上写的文字备注会完整保留。
                </div>
              )}
            </div>

            {!outcome.diff.isNewDataset && outcome.diff.methodChanges.length > 0 && (
              <div
                className="space-y-1.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs leading-relaxed text-[#92400E]"
                data-testid="method-change-warning"
              >
                <p className="font-semibold">
                  注意：有 {outcome.diff.methodChanges.length} 条策略的计算方法发生变更
                </p>
                <ul className="space-y-1">
                  {outcome.diff.methodChanges.map((mc) => (
                    <li key={`${mc.comparisonId}:${mc.seriesId}`}>
                      • {mc.seriesName}（{mc.changedFields.join('、')}）
                    </li>
                  ))}
                </ul>
                <p className="text-[#B45309]">
                  若属于更换新策略，建议在 Mac 端使用新系列 ID；若确认是预期调整，可直接点击“确认更新”。
                </p>
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={onCancel}
                disabled={isBusy}
                className="min-h-[48px] flex-1 rounded-xl border border-[#D1D5DB] bg-white text-sm font-medium text-[#374151] hover:bg-[#F7F8FA] disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void onConfirm()}
                disabled={isBusy}
                className="min-h-[48px] flex-1 rounded-xl bg-[#1D4ED8] text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50"
              >
                {isBusy ? '正在保存…' : outcome.status === 'new' ? '确认导入' : '确认更新'}
              </button>
            </div>
          </div>
        )}

        {/* Backup Restore Preview (supports protected in-place overwrite) */}
        {outcome.ok && outcome.kind === 'backup' && (
          <div className="mt-4 space-y-4">
            <div className="space-y-2.5 rounded-xl border border-[#E5E8EE] bg-[#F7F8FA] p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6B7280]">备份性质</span>
                <span className="font-medium text-[#111827]">
                  {outcome.backup.bundle.data_kind === 'demo' ? '虚构演示备份' : '个人完整备份'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6B7280]">备份版本</span>
                <span className="font-num font-medium text-[#111827]">
                  第 {outcome.backup.bundle.revision} 版 · 含 {outcome.backupNotesCount} 条本机备注
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#6B7280]">包含账户</span>
                <span className="text-right font-medium text-[#111827]">
                  {outcome.diff.accountNames.join('、')}
                </span>
              </div>
              {outcome.status === 'restore_overwrite' && (
                <div className="border-t border-[#E5E8EE] pt-2.5 text-xs leading-relaxed text-[#9A3412]">
                  手机里已有同一套数据（当前第 {outcome.diff.previousRevision} 版，含 {outcome.existingNotesCount} 条本机备注）。确认恢复后会用这份备份原地替换该数据集。
                </div>
              )}
            </div>

            {outcome.status === 'restore_overwrite' && onExportCurrentBeforeRestore && (
              <button
                type="button"
                onClick={onExportCurrentBeforeRestore}
                disabled={isBusy}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#D1D5DB] bg-white px-4 text-sm font-medium text-[#374151] hover:bg-[#F7F8FA]"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>先导出当前数据留底（可选）</span>
              </button>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={onCancel}
                disabled={isBusy}
                className="min-h-[48px] flex-1 rounded-xl border border-[#D1D5DB] bg-white text-sm font-medium text-[#374151] hover:bg-[#F7F8FA] disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void onConfirm()}
                disabled={isBusy}
                className="min-h-[48px] flex-1 rounded-xl bg-[#1D4ED8] text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50"
              >
                {isBusy
                  ? '正在恢复…'
                  : outcome.status === 'restore_overwrite'
                  ? '确认覆盖恢复'
                  : '确认恢复'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
