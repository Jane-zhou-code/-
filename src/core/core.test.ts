import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeCommonWindow, formatPercent, formatSpreadPP, buildQuickPresets } from './analytics';
import { canonicalizeJson, hashCanonicalJson, parseJsonStrict } from './canonical';
import { validateImportPayload } from './validator';
import { buildBackupJson, createMemoryStore } from './storage';
import type { BacktestBundle, ComparisonItem, LocalNote, StoredDatasetRecord } from '../types/protocol';

const FIXTURE_DIR = path.resolve(process.cwd(), 'public/assets/aistudio');
const R1_TEXT = fs.readFileSync(path.join(FIXTURE_DIR, '03___________d5163fa3.json'), 'utf8');
const R2_TEXT = fs.readFileSync(path.join(FIXTURE_DIR, '04___________4c4b44b3.json'), 'utf8');
const BACKUP_TEXT = fs.readFileSync(path.join(FIXTURE_DIR, '05____________6d76b76f.json'), 'utf8');

function toDatasetMap(records: StoredDatasetRecord[]): Map<string, StoredDatasetRecord> {
  return new Map(records.map((r) => [r.dataset_id, r]));
}

function toNotesMap(notes: LocalNote[]): Map<string, LocalNote[]> {
  const m = new Map<string, LocalNote[]>();
  for (const n of notes) {
    const arr = m.get(n.dataset_id) ?? [];
    arr.push(n);
    m.set(n.dataset_id, arr);
  }
  return m;
}

test('1. 首次导入 03：解析完整结构与数量正确', async () => {
  const store = createMemoryStore();
  const snap = await store.loadAll();
  const res = validateImportPayload(R1_TEXT, toDatasetMap(snap.datasets), toNotesMap(snap.notes));
  assert.equal(res.ok, true);
  assert.equal(res.kind, 'bundle');
  assert.equal(res.status, 'new');
  assert.equal(res.bundle.accounts.length, 2);
  assert.equal(res.bundle.batches.length, 2);
  assert.equal(res.bundle.securities.length, 65);
  assert.equal(res.diff.adoptedCount, 53);
  const holdingsTotal = res.bundle.holdings_snapshots.reduce((acc, h) => acc + h.positions.length, 0);
  assert.equal(holdingsTotal, 53);
  assert.equal(res.bundle.data_kind, 'demo');
});

test('2. 改缩进与对象键顺序后重导 03：判定为同一版本不重复写入', async () => {
  const store = createMemoryStore();
  const r1 = validateImportPayload(R1_TEXT, new Map(), new Map());
  assert.equal(r1.ok, true);
  assert.equal(r1.kind, 'bundle');
  await store.saveBundleUpdate(r1.bundle, r1.contentHash);

  // Reverse key order recursively and minify
  const reverseKeys = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(reverseKeys);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).reverse()) {
        out[k] = reverseKeys((v as Record<string, unknown>)[k]);
      }
      return out;
    }
    return v;
  };
  const reformatted = JSON.stringify(reverseKeys(JSON.parse(R1_TEXT)));
  assert.equal(hashCanonicalJson(JSON.parse(reformatted)), r1.contentHash);
  assert.equal(canonicalizeJson(JSON.parse(reformatted)), canonicalizeJson(r1.bundle));

  const snap = await store.loadAll();
  const res = validateImportPayload(reformatted, toDatasetMap(snap.datasets), toNotesMap(snap.notes));
  assert.equal(res.ok, true);
  assert.equal(res.kind, 'bundle');
  assert.equal(res.status, 'identical');
});

test('3. 新增手机备注后再导入 04：更新曲线与研究理由，备注完好无损', async () => {
  const store = createMemoryStore();
  const r1 = validateImportPayload(R1_TEXT, new Map(), new Map());
  assert.equal(r1.ok, true);
  assert.equal(r1.kind, 'bundle');
  await store.saveBundleUpdate(r1.bundle, r1.contentHash);

  const note: LocalNote = {
    id: 'local-note-1',
    dataset_id: 'demo-mobile-v1',
    account_id: 'demo-blue',
    batch_id: 'demo-blue-2026q3',
    security_id: 'demo-blue-stock-001',
    kind: 'supplement',
    decision: null,
    text: 'Jane 手机备注：观察其分红稳定性',
    created_at: '2026-11-22T12:00:00+08:00',
    updated_at: '2026-11-22T12:00:00+08:00',
  };
  await store.upsertNote(note);

  const snap1 = await store.loadAll();
  const r2 = validateImportPayload(R2_TEXT, toDatasetMap(snap1.datasets), toNotesMap(snap1.notes));
  assert.equal(r2.ok, true);
  assert.equal(r2.kind, 'bundle');
  assert.equal(r2.status, 'update');
  assert.equal(r2.diff.addedWeeks, 1);
  assert.equal(r2.diff.modifiedMemberRecords, 1);
  await store.saveBundleUpdate(r2.bundle, r2.contentHash);

  const snap2 = await store.loadAll();
  assert.equal(snap2.datasets[0].current_revision, 2);
  assert.equal(snap2.notes.length, 1);
  assert.equal(snap2.notes[0].text, note.text);
  assert.equal(snap2.notes[0].created_at, note.created_at);
  const stock1 = snap2.datasets[0].bundle.batches[0].members.find((m) => m.security_id === 'demo-blue-stock-001');
  assert.ok(stock1?.research_reason?.includes('手机本地备注应仍保留'));
});

test('4. 已有 04 时导入旧包 03 拒绝；修改 04 内容但保持 revision 2 报冲突', async () => {
  const store = createMemoryStore();
  const r2 = validateImportPayload(R2_TEXT, new Map(), new Map());
  assert.equal(r2.ok, true);
  assert.equal(r2.kind, 'bundle');
  await store.saveBundleUpdate(r2.bundle, r2.contentHash);

  const snap = await store.loadAll();
  const older = validateImportPayload(R1_TEXT, toDatasetMap(snap.datasets), toNotesMap(snap.notes));
  assert.equal(older.ok, false);
  assert.equal(older.code, 'older_revision');

  const tampered = JSON.parse(R2_TEXT) as BacktestBundle;
  tampered.description = '被改过的同版本包';
  const conflict = validateImportPayload(JSON.stringify(tampered), toDatasetMap(snap.datasets), toNotesMap(snap.notes));
  assert.equal(conflict.ok, false);
  assert.equal(conflict.code, 'revision_conflict');
});

test('5. 高版本删除旧证券、旧批次成员或旧周日期：拦截不完整历史包', async () => {
  const store = createMemoryStore();
  const r2 = validateImportPayload(R2_TEXT, new Map(), new Map());
  assert.equal(r2.ok, true);
  assert.equal(r2.kind, 'bundle');
  await store.saveBundleUpdate(r2.bundle, r2.contentHash);
  const snap = await store.loadAll();

  const missingWeek = JSON.parse(R2_TEXT) as BacktestBundle;
  missingWeek.revision = 3;
  missingWeek.bundle_id = 'demo-mobile-r3-bad';
  missingWeek.comparisons[0].grid.pop();
  for (const s of missingWeek.comparisons[0].series) s.points.pop();

  const res = validateImportPayload(JSON.stringify(missingWeek), toDatasetMap(snap.datasets), toNotesMap(snap.notes));
  assert.equal(res.ok, false);
  assert.equal(res.code, 'incomplete_history');
});

test('6 & 8 & 9. 蓝筹 03 与 04 收益、收益差、周回撤及指数动态截断精确无误', () => {
  const b1 = JSON.parse(R1_TEXT) as BacktestBundle;
  const blue1 = b1.comparisons.find((c) => c.id === 'demo-blue-comparison')!;
  const a1 = computeCommonWindow(blue1, 'demo-blue-submitted', 'demo-blue-adopted');
  assert.equal(a1.startDate, '2026-10-30');
  assert.equal(a1.endDate, '2026-11-20');
  assert.ok(Math.abs(a1.benchmark.cumulativeReturn! - 0.03) < 1e-9);
  assert.ok(Math.abs(a1.compared.cumulativeReturn! - 0.04) < 1e-9);
  assert.ok(Math.abs(a1.spread! - 0.01) < 1e-9);
  assert.ok(Math.abs(a1.benchmark.maxWeeklyDrawdown! - (1 - 1.01 / 1.02)) < 1e-9);
  assert.ok(Math.abs(a1.compared.maxWeeklyDrawdown! - (1 - 1.015 / 1.025)) < 1e-9);
  assert.equal(formatPercent(a1.benchmark.cumulativeReturn, { signed: true }), '+3.0%');
  assert.equal(formatSpreadPP(a1.spread), '+1.0 个百分点');

  const b2 = JSON.parse(R2_TEXT) as BacktestBundle;
  const blue2 = b2.comparisons.find((c) => c.id === 'demo-blue-comparison')!;
  const a2 = computeCommonWindow(blue2, 'demo-blue-submitted', 'demo-blue-adopted');
  assert.equal(a2.endDate, '2026-11-27');
  assert.ok(Math.abs(a2.benchmark.cumulativeReturn! - 0.0197) < 1e-9);
  assert.ok(Math.abs(a2.compared.cumulativeReturn! - 0.0296) < 1e-9);
  assert.ok(Math.abs(a2.spread! - 0.0099) < 1e-9);
  assert.ok(Math.abs(a2.benchmark.maxWeeklyDrawdown! - 0.01) < 1e-9);
  assert.ok(Math.abs(a2.compared.maxWeeklyDrawdown! - 0.01) < 1e-9);

  // Adding demo index automatically pulls common window back to 2026-11-20
  const a2WithIdx = computeCommonWindow(blue2, 'demo-blue-market', 'demo-blue-adopted');
  assert.equal(a2WithIdx.endDate, '2026-11-20');
  assert.equal(a2WithIdx.truncatedByMissingData, true);
  assert.equal(a2WithIdx.benchmark.ownLatestDate, '2026-11-20');
  assert.equal(a2WithIdx.compared.ownLatestDate, '2026-11-27');
  assert.ok(a2WithIdx.benchmark.firstMissingReason?.includes('指数本周尚未发布'));

  // Quick presets generation uses real series names
  const presets = buildQuickPresets(blue2);
  assert.ok(presets.length >= 3);
  assert.equal(presets[0].label, '采用名单等权 vs 送筛名单等权');
  assert.equal(presets[0].benchmarkId, 'demo-blue-submitted');
  assert.equal(presets[0].comparedId, 'demo-blue-adopted');
});

test('7 & 10. 中间完整周缺口在缺口前停止；仅基点时显示无可比周', () => {
  const b2 = JSON.parse(R2_TEXT) as BacktestBundle;
  const comp: ComparisonItem = JSON.parse(JSON.stringify(b2.comparisons[0]));
  // Create a mid-series gap on 2026-11-13
  comp.series[1].points[2] = { date: '2026-11-13', nav: null, missing_reason: '中间周缺失测试' };
  const midGap = computeCommonWindow(comp, 'demo-blue-submitted', 'demo-blue-adopted');
  assert.deepEqual(midGap.commonDates, ['2026-10-30', '2026-11-06']);
  assert.equal(midGap.endDate, '2026-11-06');

  // Baseline-only case
  const baseOnly: ComparisonItem = JSON.parse(JSON.stringify(b2.comparisons[0]));
  baseOnly.grid = [baseOnly.grid[0]];
  for (const s of baseOnly.series) s.points = [s.points[0]];
  const emptyWin = computeCommonWindow(baseOnly, 'demo-blue-submitted', 'demo-blue-adopted');
  assert.equal(emptyWin.hasComparableWeek, false);
  assert.equal(emptyWin.spread, null);
  assert.equal(emptyWin.compared.cumulativeReturn, null);
  assert.equal(formatSpreadPP(emptyWin.spread), '—');
});

test('11. 重复键、非法JSON、未知版本、负NAV、缺失原因不配对全部整包拒绝', () => {
  const dup = parseJsonStrict('{"a": 1, "a": 2}');
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'duplicate_key');

  const badJson = validateImportPayload('{broken', new Map(), new Map());
  assert.equal(badJson.ok, false);
  assert.equal(badJson.code, 'invalid_json');

  const badVer = JSON.parse(R1_TEXT) as Record<string, unknown>;
  badVer.schema_version = '2.0.0';
  const verRes = validateImportPayload(JSON.stringify(badVer), new Map(), new Map());
  assert.equal(verRes.ok, false);
  assert.equal(verRes.code, 'unsupported_version');

  const negNav = JSON.parse(R1_TEXT) as BacktestBundle;
  negNav.comparisons[0].series[0].points[1].nav = -0.5;
  const negRes = validateImportPayload(JSON.stringify(negNav), new Map(), new Map());
  assert.equal(negRes.ok, false);

  const missingReasonErr = JSON.parse(R1_TEXT) as BacktestBundle;
  missingReasonErr.comparisons[0].series[0].points[1].nav = null;
  missingReasonErr.comparisons[0].series[0].points[1].missing_reason = null;
  const mrRes = validateImportPayload(JSON.stringify(missingReasonErr), new Map(), new Map());
  assert.equal(mrRes.ok, false);
});

test('12 & 13. 存储失败回滚保护；备份导出与受保护原地恢复', async () => {
  const store = createMemoryStore();
  const r1 = validateImportPayload(R1_TEXT, new Map(), new Map());
  assert.equal(r1.ok, true);
  assert.equal(r1.kind, 'bundle');
  await store.saveBundleUpdate(r1.bundle, r1.contentHash);

  // Simulate write failure on update
  store.setFailNextWrite(true);
  const r2 = validateImportPayload(R2_TEXT, toDatasetMap((await store.loadAll()).datasets), new Map());
  assert.equal(r2.ok, true);
  assert.equal(r2.kind, 'bundle');
  await assert.rejects(() => store.saveBundleUpdate(r2.bundle, r2.contentHash));
  assert.equal((await store.loadAll()).datasets[0].current_revision, 1);

  // Restore 05 backup onto existing dataset -> returns restore_overwrite with counts
  const snapBefore = await store.loadAll();
  const backupCheck = validateImportPayload(
    BACKUP_TEXT,
    toDatasetMap(snapBefore.datasets),
    toNotesMap(snapBefore.notes)
  );
  assert.equal(backupCheck.ok, true);
  assert.equal(backupCheck.kind, 'backup');
  assert.equal(backupCheck.status, 'restore_overwrite');
  assert.equal(backupCheck.backupNotesCount, 1);

  await store.restoreBackup(backupCheck.backup, backupCheck.contentHash);
  const snapAfter = await store.loadAll();
  assert.equal(snapAfter.datasets[0].current_revision, 2);
  assert.equal(snapAfter.notes.length, 1);
  assert.equal(snapAfter.notes[0].id, 'demo-note-001');

  // Re-export backup roundtrip validates cleanly on fresh store
  const exported = JSON.stringify(buildBackupJson(snapAfter.datasets[0].bundle, snapAfter.notes));
  const freshCheck = validateImportPayload(exported, new Map(), new Map());
  assert.equal(freshCheck.ok, true);
  assert.equal(freshCheck.kind, 'backup');
  assert.equal(freshCheck.status, 'restore_new');
});

test('14. 回归测试（验收#3）：default_series_ids 放指数时绝不误标“采用 vs 送筛”且不重项', () => {
  const b2 = JSON.parse(R2_TEXT) as BacktestBundle;
  const reordered: ComparisonItem = JSON.parse(JSON.stringify(b2.comparisons[0]));
  reordered.default_series_ids = ['demo-blue-market', 'demo-blue-adopted'];

  const presets = buildQuickPresets(reordered);
  assert.equal(presets[0].benchmarkId, 'demo-blue-market');
  assert.equal(presets[0].comparedId, 'demo-blue-adopted');
  assert.equal(presets[0].label, '采用名单等权 vs 演示全收益指数');
  assert.ok(!presets.some((p) => p.label === '采用 vs 送筛'));

  // Ensure no duplicate (comparedId, benchmarkId) pairs
  const keys = presets.map((p) => `${p.comparedId}::${p.benchmarkId}::${p.referenceId ?? ''}`);
  assert.equal(new Set(keys).size, keys.length);
});

test('15. 回归测试（验收#4）：检测同系列实质方法变更，并与纯补充说明修改区分', async () => {
  const store = createMemoryStore();
  const r2 = validateImportPayload(R2_TEXT, new Map(), new Map());
  assert.equal(r2.ok, true);
  assert.equal(r2.kind, 'bundle');
  await store.saveBundleUpdate(r2.bundle, r2.contentHash);
  const snap = await store.loadAll();

  // Case A: Substantive method change (initial_stock_ratio + weight_rule)
  const r3Substantive = JSON.parse(R2_TEXT) as BacktestBundle;
  r3Substantive.revision = 3;
  r3Substantive.bundle_id = 'demo-mobile-r3-method';
  r3Substantive.comparisons[0].series[1].method.initial_stock_ratio = 1;
  r3Substantive.comparisons[0].series[1].method.weight_rule = '改为市值加权';

  const checkSub = validateImportPayload(
    JSON.stringify(r3Substantive),
    toDatasetMap(snap.datasets),
    toNotesMap(snap.notes)
  );
  assert.equal(checkSub.ok, true);
  assert.equal(checkSub.kind, 'bundle');
  assert.equal(checkSub.status, 'update');
  assert.equal(checkSub.diff.methodChanges.length, 1);
  assert.equal(checkSub.diff.methodChanges[0].seriesId, 'demo-blue-adopted');
  assert.deepEqual(checkSub.diff.methodChanges[0].changedFields, ['初始股票比例', '权重规则']);
  assert.equal(checkSub.diff.methodNoteOnlyChangesCount, 0);

  // Case B: Note-only wording change should NOT trigger substantive methodChanges
  const r3NoteOnly = JSON.parse(R2_TEXT) as BacktestBundle;
  r3NoteOnly.revision = 3;
  r3NoteOnly.bundle_id = 'demo-mobile-r3-note';
  r3NoteOnly.comparisons[0].series[1].method.note = '仅微调说明文案，规则不变';

  const checkNote = validateImportPayload(
    JSON.stringify(r3NoteOnly),
    toDatasetMap(snap.datasets),
    toNotesMap(snap.notes)
  );
  assert.equal(checkNote.ok, true);
  assert.equal(checkNote.kind, 'bundle');
  assert.equal(checkNote.diff.methodChanges.length, 0);
  assert.equal(checkNote.diff.methodNoteOnlyChangesCount, 1);
});

test('16. 回归测试（验收#5）：不同数据集恢复同名备注 ID 互不覆盖，删除按数据集隔离', async () => {
  const store = createMemoryStore();
  const backupA = JSON.parse(BACKUP_TEXT);
  backupA.bundle.dataset_id = 'dataset-alpha';
  backupA.local_notes[0].dataset_id = 'dataset-alpha';
  backupA.local_notes[0].id = 'shared-note-id';
  backupA.local_notes[0].text = '数据集 A 的备注';

  const backupB = JSON.parse(BACKUP_TEXT);
  backupB.bundle.dataset_id = 'dataset-beta';
  backupB.local_notes[0].dataset_id = 'dataset-beta';
  backupB.local_notes[0].id = 'shared-note-id';
  backupB.local_notes[0].text = '数据集 B 的备注';

  const checkA = validateImportPayload(JSON.stringify(backupA), new Map(), new Map());
  assert.equal(checkA.ok, true);
  assert.equal(checkA.kind, 'backup');
  await store.restoreBackup(checkA.backup, checkA.contentHash);

  const snapA = await store.loadAll();
  const checkB = validateImportPayload(
    JSON.stringify(backupB),
    toDatasetMap(snapA.datasets),
    toNotesMap(snapA.notes)
  );
  assert.equal(checkB.ok, true);
  assert.equal(checkB.kind, 'backup');
  await store.restoreBackup(checkB.backup, checkB.contentHash);

  const snapBoth = await store.loadAll();
  assert.equal(snapBoth.datasets.length, 2);
  assert.equal(snapBoth.notes.length, 2);
  assert.equal(
    snapBoth.notes.find((n) => n.dataset_id === 'dataset-alpha')?.text,
    '数据集 A 的备注'
  );
  assert.equal(
    snapBoth.notes.find((n) => n.dataset_id === 'dataset-beta')?.text,
    '数据集 B 的备注'
  );

  // Deleting shared-note-id in dataset-alpha must NOT delete dataset-beta's note
  await store.deleteNote('dataset-alpha', 'shared-note-id');
  const snapAfterDelete = await store.loadAll();
  assert.equal(snapAfterDelete.notes.length, 1);
  assert.equal(snapAfterDelete.notes[0].dataset_id, 'dataset-beta');
});
