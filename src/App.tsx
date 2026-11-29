import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Database, FileUp, LineChart, ListChecks, WifiOff } from 'lucide-react';
import type { LocalNote, StoredDatasetRecord, ValidationOutcome } from './types/protocol';
import { buildBackupJson, createIndexedDbStore } from './core/storage';
import { validateImportPayload } from './core/validator';
import { DEMO_R1_JSON_TEXT } from './data/demoBundle';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { WelcomeScreen } from './components/WelcomeScreen';
import { CompareView, type SeriesSelection } from './components/CompareView';
import { PoolView } from './components/PoolView';
import { DataView } from './components/DataView';
import { ImportPreviewModal } from './components/ImportPreviewModal';

type AppTab = 'compare' | 'pool' | 'data';

const store = createIndexedDbStore();

export default function App() {
  const [loading, setLoading] = useState(true);
  const [datasets, setDatasets] = useState<StoredDatasetRecord[]>([]);
  const [notes, setNotes] = useState<LocalNote[]>([]);
  const [activeDatasetId, setActiveDatasetId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('compare');
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [selectedComparisonId, setSelectedComparisonId] = useState<string>('');
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [seriesSelectionsByKey, setSeriesSelectionsByKey] = useState<Record<string, SeriesSelection>>({});

  const [pendingOutcome, setPendingOutcome] = useState<ValidationOutcome | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isOnline = useOnlineStatus();

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const syncSelectionForDataset = useCallback((ds: StoredDatasetRecord | null) => {
    if (!ds) {
      setSelectedAccountId('');
      setSelectedComparisonId('');
      setSelectedBatchId('');
      return;
    }
    const firstAcc = ds.bundle.accounts[0]?.id ?? '';
    const firstComp =
      ds.bundle.comparisons.find((c) => c.account_id === firstAcc)?.id ??
      ds.bundle.comparisons[0]?.id ??
      '';
    const firstBatch =
      ds.bundle.batches.find((b) => b.account_id === firstAcc)?.id ??
      ds.bundle.batches[0]?.id ??
      '';
    setSelectedAccountId((prev) =>
      ds.bundle.accounts.some((a) => a.id === prev) ? prev : firstAcc
    );
    setSelectedComparisonId((prev) =>
      ds.bundle.comparisons.some((c) => c.id === prev) ? prev : firstComp
    );
    setSelectedBatchId((prev) =>
      ds.bundle.batches.some((b) => b.id === prev) ? prev : firstBatch
    );
  }, []);

  const refreshFromStore = useCallback(async () => {
    const snap = await store.loadAll();
    setDatasets(snap.datasets);
    setNotes(snap.notes);
    const active =
      snap.datasets.find((d) => d.dataset_id === snap.activeDatasetId) ??
      snap.datasets[0] ??
      null;
    setActiveDatasetId(active?.dataset_id ?? null);
    syncSelectionForDataset(active);
    return snap;
  }, [syncSelectionForDataset]);

  // Initial load (+ support ?autostart=1 to open bundled demo directly for testing)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snap = await refreshFromStore();
        const params = new URLSearchParams(window.location.search);
        if (!cancelled && snap.datasets.length === 0 && params.get('autostart') === '1') {
          const check = validateImportPayload(DEMO_R1_JSON_TEXT, new Map(), new Map());
          if (check.ok && check.kind === 'bundle') {
            await store.saveBundleUpdate(check.bundle, check.contentHash);
            await refreshFromStore();
          }
        }
      } catch {
        if (!cancelled) showToast('读取本机数据失败，请刷新页面重试');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshFromStore, showToast]);

  const activeDataset = useMemo(
    () => datasets.find((d) => d.dataset_id === activeDatasetId) ?? datasets[0] ?? null,
    [datasets, activeDatasetId]
  );

  const datasetsById = useMemo(
    () => new Map(datasets.map((d) => [d.dataset_id, d])),
    [datasets]
  );

  const notesByDatasetId = useMemo(() => {
    const m = new Map<string, LocalNote[]>();
    for (const n of notes) {
      const arr = m.get(n.dataset_id) ?? [];
      arr.push(n);
      m.set(n.dataset_id, arr);
    }
    return m;
  }, [notes]);

  const inspectRawJson = useCallback(
    (rawText: string) => {
      if (isBusy) return;
      const outcome = validateImportPayload(rawText, datasetsById, notesByDatasetId);
      setPendingOutcome(outcome);
    },
    [isBusy, datasetsById, notesByDatasetId]
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isBusy) return;
    try {
      const text = await file.text();
      inspectRawJson(text);
    } catch {
      setPendingOutcome({
        ok: false,
        code: 'invalid_json',
        userMessage: '读取所选文件失败，请确认文件完整后重试。',
        technicalDetails: ['File.text() 读取异常'],
      });
    }
  };

  const triggerFilePicker = () => {
    if (isBusy) return;
    fileInputRef.current?.click();
  };

  const handleStartDemo = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      const existingDemo = datasets.find((d) => d.data_kind === 'demo');
      if (existingDemo) {
        await store.setActiveDatasetId(existingDemo.dataset_id);
        setActiveDatasetId(existingDemo.dataset_id);
        syncSelectionForDataset(existingDemo);
        setActiveTab('compare');
        return;
      }
      const check = validateImportPayload(DEMO_R1_JSON_TEXT, datasetsById, notesByDatasetId);
      if (check.ok && check.kind === 'bundle') {
        await store.saveBundleUpdate(check.bundle, check.contentHash);
        await refreshFromStore();
        setActiveTab('compare');
        showToast('已载入虚构演示数据');
      }
    } catch {
      showToast('载入演示数据失败，请重试');
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmPending = async () => {
    if (!pendingOutcome || !pendingOutcome.ok || isBusy) return;
    setIsBusy(true);
    try {
      if (pendingOutcome.kind === 'bundle' && pendingOutcome.status !== 'identical') {
        await store.saveBundleUpdate(pendingOutcome.bundle, pendingOutcome.contentHash);
        await refreshFromStore();
        setPendingOutcome(null);
        setActiveTab('compare');
        showToast(
          pendingOutcome.status === 'new'
            ? `已导入第 ${pendingOutcome.bundle.revision} 版数据`
            : `已更新至第 ${pendingOutcome.bundle.revision} 版，本机备注已保留`
        );
      } else if (pendingOutcome.kind === 'backup') {
        await store.restoreBackup(pendingOutcome.backup, pendingOutcome.contentHash);
        await refreshFromStore();
        setPendingOutcome(null);
        setActiveTab('compare');
        showToast(`已恢复备份（第 ${pendingOutcome.backup.bundle.revision} 版）`);
      }
    } catch {
      showToast('本机保存失败，原数据未受影响，请检查手机剩余空间后重试');
    } finally {
      setIsBusy(false);
    }
  };

  const exportBackupForDataset = useCallback(
    (ds: StoredDatasetRecord) => {
      const backupObj = buildBackupJson(ds.bundle, notes);
      const blob = new Blob([JSON.stringify(backupObj, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `股池回看备份_${ds.dataset_id}_r${ds.current_revision}_${dateStamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('已导出完整备份文件');
    },
    [notes, showToast]
  );

  const handleSwitchDataset = async (datasetId: string) => {
    const target = datasets.find((d) => d.dataset_id === datasetId);
    if (!target) return;
    await store.setActiveDatasetId(datasetId);
    setActiveDatasetId(datasetId);
    syncSelectionForDataset(target);
    setActiveTab('compare');
  };

  const handleDeleteDataset = async (datasetId: string) => {
    await store.deleteDataset(datasetId);
    await refreshFromStore();
    showToast('已清空该数据集');
  };

  const handleSaveNote = async (note: LocalNote) => {
    await store.upsertNote(note);
    await refreshFromStore();
    showToast('已保存本机备注');
  };

  const handleDeleteNote = async (datasetId: string, noteId: string) => {
    await store.deleteNote(datasetId, noteId);
    await refreshFromStore();
    showToast('已删除备注');
  };

  const handleChangeSeriesSelection = useCallback(
    (comparisonId: string, next: SeriesSelection) => {
      if (!activeDataset) return;
      const key = `${activeDataset.dataset_id}::${comparisonId}`;
      setSeriesSelectionsByKey((prev) => ({ ...prev, [key]: next }));
    },
    [activeDataset]
  );

  // Hidden permissive file input so Android/Xiaomi DocumentsUI never greys out .json files from WeChat
  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".json,application/json,text/plain,*/*"
      onChange={(e) => void handleFileChange(e)}
      className="hidden"
      aria-label="选择 JSON 数据包或备份文件"
      data-testid="json-file-input"
    />
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F8FA] text-sm text-[#6B7280]">
        正在加载本机数据…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#111827]">
      {hiddenFileInput}

      {!activeDataset ? (
        <WelcomeScreen
          onPickFile={triggerFilePicker}
          onPasteJson={inspectRawJson}
          onStartDemo={() => void handleStartDemo()}
          isBusy={isBusy}
        />
      ) : (
        <>
          {/* Compact Top Bar: 52px mobile, 3-zone contract on desktop */}
          <header className="sticky top-0 z-30 h-[52px] border-b border-[#E5E8EE] bg-white/92 backdrop-blur-md">
            <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8">
              {/* Zone 1: Single-line Brand wordmark */}
              <span className="shrink-0 whitespace-nowrap text-base font-bold tracking-tight text-[#111827]">
                股池回看
              </span>

              {/* Zone 2: Desktop clean single-line text navigation */}
              <nav aria-label="主导航" className="hidden items-center gap-6 md:flex">
                {(
                  [
                    { id: 'compare', label: '策略对比' },
                    { id: 'pool', label: '名单仓位' },
                    { id: 'data', label: '数据备份' },
                  ] as { id: AppTab; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap border-b-2 text-sm font-medium transition-colors ${
                      activeTab === item.id
                        ? 'border-[#1D4ED8] text-[#1D4ED8]'
                        : 'border-transparent text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </nav>

              {/* Zone 3: Single primary action */}
              <button
                type="button"
                onClick={triggerFilePicker}
                disabled={isBusy}
                className="flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1D4ED8] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-50"
              >
                <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>导入 / 更新</span>
              </button>
            </div>
          </header>

          {/* Main Content Container */}
          <main className="mx-auto w-full max-w-6xl px-4 pb-24 pt-3 sm:px-6 md:pb-12 md:pt-5">
            {/* Unboxed persistent Demo / Personal data kind notice (flows with content, not sticky) */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-2 text-[#6B7280]" data-testid="dataset-kind-banner">
                {activeDataset.data_kind === 'demo' ? (
                  <span className="font-semibold text-[#B45309]">
                    当前为虚构演示数据（非真实持仓或行情）
                  </span>
                ) : (
                  <span className="font-medium text-[#374151]">个人数据 · 仅存本机</span>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-num">第 {activeDataset.current_revision} 版</span>
              </div>
              {!isOnline && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B45309]">
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>当前离线 · 正常使用本机数据</span>
                </span>
              )}
            </div>

            {activeTab === 'compare' && (
              <CompareView
                bundle={activeDataset.bundle}
                selectedAccountId={selectedAccountId}
                onSelectAccount={setSelectedAccountId}
                selectedComparisonId={selectedComparisonId}
                onSelectComparison={setSelectedComparisonId}
                seriesSelectionsByKey={seriesSelectionsByKey}
                onChangeSeriesSelection={handleChangeSeriesSelection}
              />
            )}

            {activeTab === 'pool' && (
              <PoolView
                bundle={activeDataset.bundle}
                notes={notes}
                selectedAccountId={selectedAccountId}
                onSelectAccount={setSelectedAccountId}
                selectedBatchId={selectedBatchId}
                onSelectBatch={setSelectedBatchId}
                onSaveNote={handleSaveNote}
                onDeleteNote={handleDeleteNote}
              />
            )}

            {activeTab === 'data' && (
              <DataView
                datasets={datasets}
                activeDataset={activeDataset}
                notes={notes}
                isBusy={isBusy}
                onSwitchDataset={(id) => void handleSwitchDataset(id)}
                onPickFile={triggerFilePicker}
                onPasteJson={inspectRawJson}
                onExportBackup={() => exportBackupForDataset(activeDataset)}
                onLoadDemo={() => void handleStartDemo()}
                onDeleteDataset={handleDeleteDataset}
              />
            )}
          </main>

          {/* Mobile Fixed Bottom Tab Bar (60px height; total sticky chrome = 112px <= 15% of 844px) */}
          <nav
            aria-label="底部切换栏"
            className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#E5E8EE] bg-white/95 backdrop-blur-md md:hidden"
          >
            <div className="grid h-[60px] grid-cols-3 items-center pb-safe">
              {(
                [
                  { id: 'compare', label: '策略对比', Icon: LineChart },
                  { id: 'pool', label: '名单仓位', Icon: ListChecks },
                  { id: 'data', label: '数据备份', Icon: Database },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                      active ? 'text-[#1D4ED8]' : 'text-[#6B7280]'
                    }`}
                  >
                    <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </>
      )}

      {/* Import / Restore Confirmation Modal */}
      {pendingOutcome && (
        <ImportPreviewModal
          outcome={pendingOutcome}
          isBusy={isBusy}
          onCancel={() => setPendingOutcome(null)}
          onConfirm={handleConfirmPending}
          onExportCurrentBeforeRestore={
            pendingOutcome.ok &&
            pendingOutcome.kind === 'backup' &&
            pendingOutcome.status === 'restore_overwrite' &&
            datasetsById.has(pendingOutcome.backup.bundle.dataset_id)
              ? () => exportBackupForDataset(datasetsById.get(pendingOutcome.backup.bundle.dataset_id)!)
              : undefined
          }
        />
      )}

      {/* Transient Non-intrusive Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-xl bg-[#111827] px-4 py-2.5 text-xs font-medium text-white shadow-lg md:bottom-6"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
