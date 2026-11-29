export type SourceType =
  | 'user_confirmation'
  | 'account_export'
  | 'market_data'
  | 'research_record'
  | 'calculation'
  | 'demo';

export type MarketCode = 'CN_SH' | 'CN_SZ' | 'CN_BJ' | 'DEMO';
export type ResearchDecision = 'keep' | 'remove' | 'watch' | 'unknown';
export type PrecisionLevel = 'exact' | 'approximate' | 'unknown';
export type HoldingsBasis = 'user_reported' | 'account_export';
export type GridPointKind = 'baseline' | 'week_close' | 'partial_week';
export type ReturnBasis = 'account_total_return' | 'index_total_return' | 'index_price_return';
export type SeriesKind = 'simulation' | 'actual' | 'market_index' | 'budget_index';
export type DataKind = 'demo' | 'personal';

export interface SourceItem {
  id: string;
  title: string;
  type: SourceType;
  as_of: string | null;
  url: string | null;
  note: string;
}

export interface AccountItem {
  id: string;
  name: string;
  currency: 'CNY';
}

export interface SecurityItem {
  id: string;
  code: string;
  name: string;
  market: MarketCode;
}

export interface BatchMember {
  security_id: string;
  research_decision: ResearchDecision;
  research_reason: string | null;
  research_recorded_at: string | null;
  adopted: boolean | null;
  user_decision_reason: string | null;
  user_decided_at: string | null;
  source_ids: string[];
}

export interface BatchItem {
  id: string;
  account_id: string;
  name: string;
  decision_date: string | null;
  holding_start_date: string | null;
  holding_end_date: string | null;
  status: 'active' | 'closed';
  members: BatchMember[];
}

export interface HoldingPosition {
  security_id: string;
  weight_ratio: number | null;
  shares: number | null;
  market_value_cny: number | null;
  precision: PrecisionLevel;
}

export interface HoldingsSnapshot {
  id: string;
  account_id: string;
  as_of: string;
  basis: HoldingsBasis;
  stock_ratio: number | null;
  precision: PrecisionLevel;
  positions: HoldingPosition[];
  source_ids: string[];
}

export interface GridPoint {
  date: string;
  kind: GridPointKind;
}

export interface SeriesPoint {
  date: string;
  nav: number | null;
  missing_reason: string | null;
}

export interface SeriesMethod {
  return_basis: ReturnBasis;
  valuation_rule: string;
  initial_stock_ratio: number | null;
  dividend_rule: string;
  cash_rule: string;
  fee_rule: string;
  rebalance_rule: string;
  weight_rule: string;
  note: string;
}

export interface ComparisonSeries {
  id: string;
  name: string;
  kind: SeriesKind;
  method: SeriesMethod;
  source_ids: string[];
  points: SeriesPoint[];
}

export interface ComparisonItem {
  id: string;
  account_id: string;
  batch_id: string | null;
  name: string;
  grid: GridPoint[];
  default_series_ids: string[];
  series: ComparisonSeries[];
  note: string;
}

export interface BacktestBundle {
  format: 'jane_backtest_bundle';
  schema_version: '1.0.0';
  dataset_id: string;
  bundle_id: string;
  revision: number;
  mode: 'full_snapshot';
  data_kind: DataKind;
  generated_at: string;
  market_timezone: 'Asia/Shanghai';
  description: string;
  sources: SourceItem[];
  accounts: AccountItem[];
  securities: SecurityItem[];
  batches: BatchItem[];
  holdings_snapshots: HoldingsSnapshot[];
  comparisons: ComparisonItem[];
}

export interface LocalNote {
  id: string;
  dataset_id: string;
  account_id: string;
  batch_id: string | null;
  security_id: string | null;
  kind: 'supplement' | 'decision';
  decision: 'adopt' | 'exclude' | 'undecided' | null;
  text: string;
  created_at: string;
  updated_at: string;
}

export interface BacktestBackup {
  format: 'jane_backtest_backup';
  schema_version: '1.0.0';
  exported_at: string;
  bundle: BacktestBundle;
  local_notes: LocalNote[];
}

export interface StoredDatasetRecord {
  dataset_id: string;
  data_kind: DataKind;
  current_revision: number;
  current_bundle_id: string;
  content_hash: string;
  bundle: BacktestBundle;
  previous_bundle: BacktestBundle | null;
  seen_bundle_hashes: Record<string, string>;
  updated_at: string;
}

export interface SeriesMethodChange {
  comparisonId: string;
  seriesId: string;
  seriesName: string;
  changedFields: string[];
}

export interface ImportDiffSummary {
  isNewDataset: boolean;
  previousRevision: number | null;
  newRevision: number;
  addedWeeks: number;
  modifiedHistoryPoints: number;
  modifiedMemberRecords: number;
  methodChanges: SeriesMethodChange[];
  methodNoteOnlyChangesCount: number;
  latestGridDate: string | null;
  accountNames: string[];
  batchCount: number;
  securityCount: number;
  adoptedCount: number;
}

export type ValidationOutcome =
  | {
      ok: true;
      kind: 'bundle';
      status: 'new' | 'update' | 'identical';
      bundle: BacktestBundle;
      contentHash: string;
      diff: ImportDiffSummary;
    }
  | {
      ok: true;
      kind: 'backup';
      status: 'restore_new' | 'restore_overwrite';
      backup: BacktestBackup;
      contentHash: string;
      diff: ImportDiffSummary;
      existingNotesCount: number;
      backupNotesCount: number;
    }
  | {
      ok: false;
      code:
        | 'file_too_large'
        | 'invalid_json'
        | 'duplicate_key'
        | 'unsupported_version'
        | 'schema_error'
        | 'semantic_error'
        | 'older_revision'
        | 'revision_conflict'
        | 'bundle_id_conflict'
        | 'data_kind_mismatch'
        | 'incomplete_history';
      userMessage: string;
      technicalDetails: string[];
    };
