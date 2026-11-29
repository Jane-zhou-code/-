import type {
  BacktestBackup,
  BacktestBundle,
  ImportDiffSummary,
  LocalNote,
  SeriesMethodChange,
  StoredDatasetRecord,
  ValidationOutcome,
} from '../types/protocol';
import { hashCanonicalJson, parseJsonStrict } from './canonical';

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MiB

const ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const HTTPS_REGEX = /^https:\/\//;

const SOURCE_TYPES = new Set([
  'user_confirmation',
  'account_export',
  'market_data',
  'research_record',
  'calculation',
  'demo',
]);
const MARKETS = new Set(['CN_SH', 'CN_SZ', 'CN_BJ', 'DEMO']);
const RESEARCH_DECISIONS = new Set(['keep', 'remove', 'watch', 'unknown']);
const PRECISIONS = new Set(['exact', 'approximate', 'unknown']);
const HOLDINGS_BASES = new Set(['user_reported', 'account_export']);
const GRID_KINDS = new Set(['baseline', 'week_close', 'partial_week']);
const RETURN_BASES = new Set(['account_total_return', 'index_total_return', 'index_price_return']);
const SERIES_KINDS = new Set(['simulation', 'actual', 'market_index', 'budget_index']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isValidId(v: unknown): v is string {
  return typeof v === 'string' && ID_REGEX.test(v);
}

function isValidString(v: unknown, maxLen = 12000): v is string {
  return typeof v === 'string' && v.length <= maxLen;
}

function isValidDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_REGEX.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidDateTime(v: unknown): v is string {
  if (typeof v !== 'string' || v.length < 19) return false;
  // Require timezone offset or Z
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(v)) return false;
  const ms = Date.parse(v);
  return Number.isFinite(ms);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function checkExactKeys(
  obj: Record<string, unknown>,
  required: string[],
  path: string,
  errors: string[]
): boolean {
  let ok = true;
  const allowed = new Set(required);
  for (const key of required) {
    if (!(key in obj)) {
      errors.push(`${path} 缺少必填字段 "${key}"`);
      ok = false;
    }
  }
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      errors.push(`${path} 包含未定义字段 "${key}"`);
      ok = false;
    }
  }
  return ok;
}

function validateBundleStructureAndSemantics(raw: unknown): {
  bundle: BacktestBundle | null;
  code: 'unsupported_version' | 'schema_error' | 'semantic_error' | null;
  errors: string[];
} {
  const errors: string[] = [];
  if (!isPlainObject(raw)) {
    return { bundle: null, code: 'schema_error', errors: ['根节点必须是 JSON 对象'] };
  }

  if (raw.format !== 'jane_backtest_bundle') {
    return {
      bundle: null,
      code: 'schema_error',
      errors: [`未知文件格式 format="${String(raw.format ?? '')}"`],
    };
  }

  if (raw.schema_version !== '1.0.0') {
    return {
      bundle: null,
      code: 'unsupported_version',
      errors: [`不支持的数据协议版本 schema_version="${String(raw.schema_version ?? '')}"（当前仅支持 1.0.0）`],
    };
  }

  const topKeys = [
    'format',
    'schema_version',
    'dataset_id',
    'bundle_id',
    'revision',
    'mode',
    'data_kind',
    'generated_at',
    'market_timezone',
    'description',
    'sources',
    'accounts',
    'securities',
    'batches',
    'holdings_snapshots',
    'comparisons',
  ];
  checkExactKeys(raw, topKeys, 'bundle', errors);

  if (!isValidId(raw.dataset_id)) errors.push('dataset_id 格式不合法');
  if (!isValidId(raw.bundle_id)) errors.push('bundle_id 格式不合法');
  if (!Number.isInteger(raw.revision) || (raw.revision as number) < 1) {
    errors.push('revision 必须是大于等于 1 的正整数');
  }
  if (raw.mode !== 'full_snapshot') errors.push('mode 必须为 full_snapshot');
  if (raw.data_kind !== 'demo' && raw.data_kind !== 'personal') {
    errors.push('data_kind 必须为 demo 或 personal');
  }
  if (!isValidDateTime(raw.generated_at)) errors.push('generated_at 必须是含时区的 ISO 时间');
  if (raw.market_timezone !== 'Asia/Shanghai') errors.push('market_timezone 必须为 Asia/Shanghai');
  if (!isValidString(raw.description)) errors.push('description 必须是字符串');

  if (errors.length > 0) {
    return { bundle: null, code: 'schema_error', errors };
  }

  const semanticErrors: string[] = [];

  // 1. sources
  const sourceIds = new Set<string>();
  if (!Array.isArray(raw.sources) || raw.sources.length < 1 || raw.sources.length > 1000) {
    errors.push('sources 必须是非空数组（1–1000项）');
  } else {
    raw.sources.forEach((s, idx) => {
      const p = `sources[${idx}]`;
      if (!isPlainObject(s)) {
        errors.push(`${p} 必须是对象`);
        return;
      }
      checkExactKeys(s, ['id', 'title', 'type', 'as_of', 'url', 'note'], p, errors);
      if (!isValidId(s.id)) errors.push(`${p}.id 格式不合法`);
      else if (sourceIds.has(s.id)) semanticErrors.push(`重复来源 ID: ${s.id}`);
      else sourceIds.add(s.id);

      if (!isValidString(s.title)) errors.push(`${p}.title 必须是字符串`);
      if (typeof s.type !== 'string' || !SOURCE_TYPES.has(s.type)) errors.push(`${p}.type 枚举不合法`);
      if (s.as_of !== null && !isValidDate(s.as_of)) errors.push(`${p}.as_of 必须是 YYYY-MM-DD 或 null`);
      if (s.url !== null && (typeof s.url !== 'string' || !HTTPS_REGEX.test(s.url))) {
        errors.push(`${p}.url 必须是 https:// 链接或 null`);
      }
      if (!isValidString(s.note)) errors.push(`${p}.note 必须是字符串`);
    });
  }

  // 2. accounts
  const accountIds = new Set<string>();
  if (!Array.isArray(raw.accounts) || raw.accounts.length < 1 || raw.accounts.length > 20) {
    errors.push('accounts 必须是非空数组（1–20项）');
  } else {
    raw.accounts.forEach((a, idx) => {
      const p = `accounts[${idx}]`;
      if (!isPlainObject(a)) {
        errors.push(`${p} 必须是对象`);
        return;
      }
      checkExactKeys(a, ['id', 'name', 'currency'], p, errors);
      if (!isValidId(a.id)) errors.push(`${p}.id 格式不合法`);
      else if (accountIds.has(a.id)) semanticErrors.push(`重复账户 ID: ${a.id}`);
      else accountIds.add(a.id);

      if (!isValidString(a.name)) errors.push(`${p}.name 必须是字符串`);
      if (a.currency !== 'CNY') errors.push(`${p}.currency 必须为 CNY`);
    });
  }

  // 3. securities
  const securityMap = new Map<string, { code: string; market: string }>();
  if (!Array.isArray(raw.securities) || raw.securities.length < 1 || raw.securities.length > 5000) {
    errors.push('securities 必须是非空数组（1–5000项）');
  } else {
    raw.securities.forEach((sec, idx) => {
      const p = `securities[${idx}]`;
      if (!isPlainObject(sec)) {
        errors.push(`${p} 必须是对象`);
        return;
      }
      checkExactKeys(sec, ['id', 'code', 'name', 'market'], p, errors);
      if (!isValidId(sec.id)) errors.push(`${p}.id 格式不合法`);
      else if (securityMap.has(sec.id)) semanticErrors.push(`重复证券 ID: ${sec.id}`);
      else securityMap.set(sec.id, { code: String(sec.code), market: String(sec.market) });

      if (!isValidString(sec.code)) errors.push(`${p}.code 必须是字符串`);
      if (!isValidString(sec.name)) errors.push(`${p}.name 必须是字符串`);
      if (typeof sec.market !== 'string' || !MARKETS.has(sec.market)) {
        errors.push(`${p}.market 枚举不合法`);
      } else if (raw.data_kind === 'personal' && sec.market === 'DEMO') {
        semanticErrors.push(`个人数据包不能包含演示市场证券 ${String(sec.id)}`);
      }
    });
  }

  // 4. batches
  const batchMap = new Map<string, { account_id: string }>();
  if (!Array.isArray(raw.batches) || raw.batches.length < 1 || raw.batches.length > 1000) {
    errors.push('batches 必须是非空数组');
  } else {
    raw.batches.forEach((b, idx) => {
      const p = `batches[${idx}]`;
      if (!isPlainObject(b)) {
        errors.push(`${p} 必须是对象`);
        return;
      }
      checkExactKeys(
        b,
        ['id', 'account_id', 'name', 'decision_date', 'holding_start_date', 'holding_end_date', 'status', 'members'],
        p,
        errors
      );
      if (!isValidId(b.id)) errors.push(`${p}.id 格式不合法`);
      else if (batchMap.has(b.id)) semanticErrors.push(`重复批次 ID: ${b.id}`);
      else batchMap.set(b.id, { account_id: String(b.account_id) });

      if (!isValidId(b.account_id)) errors.push(`${p}.account_id 格式不合法`);
      else if (!accountIds.has(b.account_id)) semanticErrors.push(`${p} 引用了不存在的账户 ${b.account_id}`);

      if (!isValidString(b.name)) errors.push(`${p}.name 必须是字符串`);
      if (b.decision_date !== null && !isValidDate(b.decision_date)) errors.push(`${p}.decision_date 格式错误`);
      if (b.holding_start_date !== null && !isValidDate(b.holding_start_date)) {
        errors.push(`${p}.holding_start_date 格式错误`);
      }
      if (b.holding_end_date !== null && !isValidDate(b.holding_end_date)) {
        errors.push(`${p}.holding_end_date 格式错误`);
      }
      if (
        typeof b.holding_start_date === 'string' &&
        typeof b.holding_end_date === 'string' &&
        b.holding_end_date < b.holding_start_date
      ) {
        semanticErrors.push(`${p} 结束日期早于建仓起始日期`);
      }
      if (b.status !== 'active' && b.status !== 'closed') errors.push(`${p}.status 枚举不合法`);

      if (!Array.isArray(b.members) || b.members.length < 1 || b.members.length > 5000) {
        errors.push(`${p}.members 必须是非空数组`);
      } else {
        const memberSecIds = new Set<string>();
        b.members.forEach((m, mIdx) => {
          const mp = `${p}.members[${mIdx}]`;
          if (!isPlainObject(m)) {
            errors.push(`${mp} 必须是对象`);
            return;
          }
          checkExactKeys(
            m,
            [
              'security_id',
              'research_decision',
              'research_reason',
              'research_recorded_at',
              'adopted',
              'user_decision_reason',
              'user_decided_at',
              'source_ids',
            ],
            mp,
            errors
          );
          if (!isValidId(m.security_id)) errors.push(`${mp}.security_id 格式不合法`);
          else {
            if (!securityMap.has(m.security_id)) {
              semanticErrors.push(`${mp} 引用了不存在的证券 ${m.security_id}`);
            }
            if (memberSecIds.has(m.security_id)) {
              semanticErrors.push(`${p} 中存在重复成员证券 ${m.security_id}`);
            }
            memberSecIds.add(m.security_id);
          }
          if (typeof m.research_decision !== 'string' || !RESEARCH_DECISIONS.has(m.research_decision)) {
            errors.push(`${mp}.research_decision 枚举不合法`);
          }
          if (m.research_reason !== null && !isValidString(m.research_reason)) {
            errors.push(`${mp}.research_reason 格式错误`);
          }
          if (m.research_recorded_at !== null && !isValidDate(m.research_recorded_at)) {
            errors.push(`${mp}.research_recorded_at 格式错误`);
          }
          if (m.adopted !== null && typeof m.adopted !== 'boolean') {
            errors.push(`${mp}.adopted 必须是布尔值或 null`);
          }
          if (m.user_decision_reason !== null && !isValidString(m.user_decision_reason)) {
            errors.push(`${mp}.user_decision_reason 格式错误`);
          }
          if (m.user_decided_at !== null && !isValidDate(m.user_decided_at)) {
            errors.push(`${mp}.user_decided_at 格式错误`);
          }
          if (!Array.isArray(m.source_ids)) {
            errors.push(`${mp}.source_ids 必须是数组`);
          } else {
            for (const sid of m.source_ids) {
              if (!isValidId(sid)) errors.push(`${mp}.source_ids 含非法 ID`);
              else if (!sourceIds.has(sid)) semanticErrors.push(`${mp} 引用了不存在的来源 ${sid}`);
            }
          }
        });
      }
    });
  }

  // 5. holdings_snapshots
  const holdingIds = new Set<string>();
  if (!Array.isArray(raw.holdings_snapshots) || raw.holdings_snapshots.length > 1000) {
    errors.push('holdings_snapshots 必须是数组');
  } else {
    raw.holdings_snapshots.forEach((h, idx) => {
      const p = `holdings_snapshots[${idx}]`;
      if (!isPlainObject(h)) {
        errors.push(`${p} 必须是对象`);
        return;
      }
      checkExactKeys(
        h,
        ['id', 'account_id', 'as_of', 'basis', 'stock_ratio', 'precision', 'positions', 'source_ids'],
        p,
        errors
      );
      if (!isValidId(h.id)) errors.push(`${p}.id 格式不合法`);
      else if (holdingIds.has(h.id)) semanticErrors.push(`重复持仓快照 ID: ${h.id}`);
      else holdingIds.add(h.id);

      if (!isValidId(h.account_id)) errors.push(`${p}.account_id 格式不合法`);
      else if (!accountIds.has(h.account_id)) semanticErrors.push(`${p} 引用了不存在的账户 ${h.account_id}`);

      if (!isValidDate(h.as_of)) errors.push(`${p}.as_of 必须是有效日期`);
      if (typeof h.basis !== 'string' || !HOLDINGS_BASES.has(h.basis)) errors.push(`${p}.basis 枚举不合法`);
      if (h.stock_ratio !== null && (!isFiniteNumber(h.stock_ratio) || h.stock_ratio < 0 || h.stock_ratio > 1)) {
        errors.push(`${p}.stock_ratio 必须在 0 到 1 之间或为 null`);
      }
      if (typeof h.precision !== 'string' || !PRECISIONS.has(h.precision)) {
        errors.push(`${p}.precision 枚举不合法`);
      }

      if (!Array.isArray(h.source_ids)) {
        errors.push(`${p}.source_ids 必须是数组`);
      } else {
        for (const sid of h.source_ids) {
          if (!isValidId(sid)) errors.push(`${p}.source_ids 含非法 ID`);
          else if (!sourceIds.has(sid)) semanticErrors.push(`${p} 引用了不存在的来源 ${sid}`);
        }
      }

      if (!Array.isArray(h.positions) || h.positions.length > 5000) {
        errors.push(`${p}.positions 必须是数组`);
      } else {
        const posSecIds = new Set<string>();
        let allWeightsExact = h.precision === 'exact' && h.stock_ratio !== null && h.positions.length > 0;
        let weightSum = 0;

        h.positions.forEach((pos, pIdx) => {
          const pp = `${p}.positions[${pIdx}]`;
          if (!isPlainObject(pos)) {
            errors.push(`${pp} 必须是对象`);
            return;
          }
          checkExactKeys(pos, ['security_id', 'weight_ratio', 'shares', 'market_value_cny', 'precision'], pp, errors);
          if (!isValidId(pos.security_id)) errors.push(`${pp}.security_id 格式不合法`);
          else {
            if (!securityMap.has(pos.security_id)) semanticErrors.push(`${pp} 引用了不存在的证券 ${pos.security_id}`);
            if (posSecIds.has(pos.security_id)) semanticErrors.push(`${p} 中存在重复持仓证券 ${pos.security_id}`);
            posSecIds.add(pos.security_id);
          }

          if (pos.weight_ratio !== null) {
            if (!isFiniteNumber(pos.weight_ratio) || pos.weight_ratio < 0 || pos.weight_ratio > 1) {
              errors.push(`${pp}.weight_ratio 必须在 0 到 1 之间或为 null`);
            } else {
              weightSum += pos.weight_ratio;
            }
          } else {
            allWeightsExact = false;
          }

          if (pos.shares !== null && (!isFiniteNumber(pos.shares) || pos.shares < 0)) {
            errors.push(`${pp}.shares 必须是非负数或 null`);
          }
          if (pos.market_value_cny !== null && (!isFiniteNumber(pos.market_value_cny) || pos.market_value_cny < 0)) {
            errors.push(`${pp}.market_value_cny 必须是非负数或 null`);
          }
          if (typeof pos.precision !== 'string' || !PRECISIONS.has(pos.precision)) {
            errors.push(`${pp}.precision 枚举不合法`);
          } else {
            if (pos.precision !== 'exact') allWeightsExact = false;
            if (h.precision === 'unknown' && pos.precision === 'exact') {
              semanticErrors.push(`${pp} 在快照精度为 unknown 时不能声明 exact`);
            }
          }
        });

        if (weightSum > 1 + 1e-6) {
          semanticErrors.push(`${p} 逐股权重之和超过 100%`);
        }
        if (allWeightsExact && typeof h.stock_ratio === 'number') {
          if (Math.abs(weightSum - h.stock_ratio) > 1e-6) {
            semanticErrors.push(
              `${p} 全部权重标记为精确，但权重之和 (${weightSum.toFixed(6)}) 与 stock_ratio (${h.stock_ratio}) 不一致`
            );
          }
        }
      }
    });
  }

  // 6. comparisons
  const comparisonIds = new Set<string>();
  const globalSeriesIds = new Set<string>();
  if (!Array.isArray(raw.comparisons) || raw.comparisons.length < 1 || raw.comparisons.length > 1000) {
    errors.push('comparisons 必须是非空数组');
  } else {
    raw.comparisons.forEach((comp, idx) => {
      const p = `comparisons[${idx}]`;
      if (!isPlainObject(comp)) {
        errors.push(`${p} 必须是对象`);
        return;
      }
      checkExactKeys(
        comp,
        ['id', 'account_id', 'batch_id', 'name', 'grid', 'default_series_ids', 'series', 'note'],
        p,
        errors
      );
      if (!isValidId(comp.id)) errors.push(`${p}.id 格式不合法`);
      else if (comparisonIds.has(comp.id)) semanticErrors.push(`重复比较组 ID: ${comp.id}`);
      else comparisonIds.add(comp.id);

      if (!isValidId(comp.account_id)) errors.push(`${p}.account_id 格式不合法`);
      else if (!accountIds.has(comp.account_id)) semanticErrors.push(`${p} 引用了不存在的账户 ${comp.account_id}`);

      if (comp.batch_id !== null) {
        if (!isValidId(comp.batch_id)) errors.push(`${p}.batch_id 格式不合法`);
        else {
          const bRef = batchMap.get(comp.batch_id);
          if (!bRef) semanticErrors.push(`${p} 引用了不存在的批次 ${comp.batch_id}`);
          else if (bRef.account_id !== comp.account_id) {
            semanticErrors.push(`${p} 归属账户与批次所属账户不一致`);
          }
        }
      }

      if (!isValidString(comp.name)) errors.push(`${p}.name 必须是字符串`);
      if (!isValidString(comp.note)) errors.push(`${p}.note 必须是字符串`);

      // grid
      const gridDates: string[] = [];
      if (!Array.isArray(comp.grid) || comp.grid.length < 1 || comp.grid.length > 3000) {
        errors.push(`${p}.grid 必须是非空数组`);
      } else {
        comp.grid.forEach((gp, gIdx) => {
          const gPath = `${p}.grid[${gIdx}]`;
          if (!isPlainObject(gp)) {
            errors.push(`${gPath} 必须是对象`);
            return;
          }
          checkExactKeys(gp, ['date', 'kind'], gPath, errors);
          if (!isValidDate(gp.date)) errors.push(`${gPath}.date 格式错误`);
          else {
            if (gridDates.length > 0 && gp.date <= gridDates[gridDates.length - 1]) {
              semanticErrors.push(`${p}.grid 日期未严格递增（${gp.date}）`);
            }
            gridDates.push(gp.date);
          }
          if (typeof gp.kind !== 'string' || !GRID_KINDS.has(gp.kind)) {
            errors.push(`${gPath}.kind 枚举不合法`);
          } else {
            if (gIdx === 0 && gp.kind !== 'baseline') {
              semanticErrors.push(`${p}.grid 第一项必须为 baseline`);
            }
            if (gIdx > 0 && gp.kind === 'baseline') {
              semanticErrors.push(`${p}.grid 只能有唯一基点 baseline`);
            }
          }
        });
      }

      // series
      const compSeriesIds = new Set<string>();
      if (!Array.isArray(comp.series) || comp.series.length < 2 || comp.series.length > 20) {
        errors.push(`${p}.series 必须包含 2–20 条曲线`);
      } else {
        comp.series.forEach((s, sIdx) => {
          const sp = `${p}.series[${sIdx}]`;
          if (!isPlainObject(s)) {
            errors.push(`${sp} 必须是对象`);
            return;
          }
          checkExactKeys(s, ['id', 'name', 'kind', 'method', 'source_ids', 'points'], sp, errors);
          if (!isValidId(s.id)) errors.push(`${sp}.id 格式不合法`);
          else {
            if (globalSeriesIds.has(s.id)) semanticErrors.push(`重复系列 ID: ${s.id}`);
            globalSeriesIds.add(s.id);
            compSeriesIds.add(s.id);
          }
          if (!isValidString(s.name)) errors.push(`${sp}.name 必须是字符串`);
          if (typeof s.kind !== 'string' || !SERIES_KINDS.has(s.kind)) errors.push(`${sp}.kind 枚举不合法`);

          // method
          if (!isPlainObject(s.method)) {
            errors.push(`${sp}.method 必须是对象`);
          } else {
            checkExactKeys(
              s.method,
              [
                'return_basis',
                'valuation_rule',
                'initial_stock_ratio',
                'dividend_rule',
                'cash_rule',
                'fee_rule',
                'rebalance_rule',
                'weight_rule',
                'note',
              ],
              `${sp}.method`,
              errors
            );
            if (typeof s.method.return_basis !== 'string' || !RETURN_BASES.has(s.method.return_basis)) {
              errors.push(`${sp}.method.return_basis 枚举不合法`);
            }
            if (
              s.method.initial_stock_ratio !== null &&
              (!isFiniteNumber(s.method.initial_stock_ratio) ||
                s.method.initial_stock_ratio < 0 ||
                s.method.initial_stock_ratio > 1)
            ) {
              errors.push(`${sp}.method.initial_stock_ratio 必须在 0 到 1 之间或为 null`);
            }
            for (const f of ['valuation_rule', 'dividend_rule', 'cash_rule', 'fee_rule', 'rebalance_rule', 'weight_rule', 'note']) {
              if (!isValidString(s.method[f])) errors.push(`${sp}.method.${f} 必须是字符串`);
            }
          }

          if (!Array.isArray(s.source_ids)) {
            errors.push(`${sp}.source_ids 必须是数组`);
          } else {
            for (const sid of s.source_ids) {
              if (!isValidId(sid)) errors.push(`${sp}.source_ids 含非法 ID`);
              else if (!sourceIds.has(sid)) semanticErrors.push(`${sp} 引用了不存在的来源 ${sid}`);
            }
          }

          // points aligned with grid
          if (!Array.isArray(s.points) || s.points.length < 1 || s.points.length > 3000) {
            errors.push(`${sp}.points 必须是非空数组`);
          } else {
            if (gridDates.length > 0 && s.points.length !== gridDates.length) {
              semanticErrors.push(`${sp}.points 长度 (${s.points.length}) 与网格长度 (${gridDates.length}) 不一致`);
            }
            s.points.forEach((pt, ptIdx) => {
              const ptp = `${sp}.points[${ptIdx}]`;
              if (!isPlainObject(pt)) {
                errors.push(`${ptp} 必须是对象`);
                return;
              }
              checkExactKeys(pt, ['date', 'nav', 'missing_reason'], ptp, errors);
              if (!isValidDate(pt.date)) errors.push(`${ptp}.date 格式错误`);
              else if (gridDates[ptIdx] && pt.date !== gridDates[ptIdx]) {
                semanticErrors.push(`${ptp}.date (${pt.date}) 与网格日期 (${gridDates[ptIdx]}) 不对齐`);
              }

              if (pt.nav === null) {
                if (typeof pt.missing_reason !== 'string' || pt.missing_reason.trim().length === 0) {
                  semanticErrors.push(`${ptp} 净值为空时必须提供非空 missing_reason`);
                }
                if (ptIdx === 0) {
                  semanticErrors.push(`${sp} 基点净值不能为 null`);
                }
              } else {
                if (!isFiniteNumber(pt.nav) || pt.nav <= 0) {
                  errors.push(`${ptp}.nav 必须是大于 0 的有限数字或 null`);
                } else if (ptIdx === 0 && Math.abs(pt.nav - 1) > 1e-9) {
                  semanticErrors.push(`${sp} 基点净值必须为 1（当前为 ${pt.nav}）`);
                }
                if (pt.missing_reason !== null) {
                  semanticErrors.push(`${ptp} 有净值时 missing_reason 必须为 null`);
                }
              }
            });
          }
        });
      }

      // default_series_ids
      if (
        !Array.isArray(comp.default_series_ids) ||
        comp.default_series_ids.length < 2 ||
        comp.default_series_ids.length > 3
      ) {
        errors.push(`${p}.default_series_ids 必须包含 2–3 个系列 ID`);
      } else {
        const dSet = new Set<string>();
        for (const dId of comp.default_series_ids) {
          if (!isValidId(dId)) errors.push(`${p}.default_series_ids 含非法 ID`);
          else {
            if (dSet.has(dId)) semanticErrors.push(`${p}.default_series_ids 存在重复项 ${dId}`);
            dSet.add(dId);
            if (!compSeriesIds.has(dId)) semanticErrors.push(`${p}.default_series_ids 引用了不存在的系列 ${dId}`);
          }
        }
      }
    });
  }

  if (errors.length > 0) {
    return { bundle: null, code: 'schema_error', errors };
  }
  if (semanticErrors.length > 0) {
    return { bundle: null, code: 'semantic_error', errors: semanticErrors };
  }

  return { bundle: raw as unknown as BacktestBundle, code: null, errors: [] };
}

function validateLocalNotes(rawNotes: unknown, bundle: BacktestBundle): string[] {
  const errors: string[] = [];
  if (!Array.isArray(rawNotes) || rawNotes.length > 10000) {
    return ['local_notes 必须是数组（最多 10000 条）'];
  }

  const accountIds = new Set(bundle.accounts.map((a) => a.id));
  const batchById = new Map(bundle.batches.map((b) => [b.id, b]));
  const securityIds = new Set(bundle.securities.map((s) => s.id));
  const noteIds = new Set<string>();

  rawNotes.forEach((n, idx) => {
    const p = `local_notes[${idx}]`;
    if (!isPlainObject(n)) {
      errors.push(`${p} 必须是对象`);
      return;
    }
    checkExactKeys(
      n,
      ['id', 'dataset_id', 'account_id', 'batch_id', 'security_id', 'kind', 'decision', 'text', 'created_at', 'updated_at'],
      p,
      errors
    );
    if (!isValidId(n.id)) errors.push(`${p}.id 格式不合法`);
    else if (noteIds.has(n.id)) errors.push(`重复补记 ID: ${n.id}`);
    else noteIds.add(n.id);

    if (n.dataset_id !== bundle.dataset_id) errors.push(`${p}.dataset_id 与备份数据包不一致`);
    if (typeof n.account_id !== 'string' || !accountIds.has(n.account_id)) {
      errors.push(`${p}.account_id 引用了不存在的账户`);
    }
    if (n.batch_id !== null) {
      if (typeof n.batch_id !== 'string' || !batchById.has(n.batch_id)) {
        errors.push(`${p}.batch_id 引用了不存在的批次`);
      } else if (batchById.get(n.batch_id)!.account_id !== n.account_id) {
        errors.push(`${p}.batch_id 不属于该账户`);
      }
    }
    if (n.security_id !== null) {
      if (typeof n.security_id !== 'string' || !securityIds.has(n.security_id)) {
        errors.push(`${p}.security_id 引用了不存在的证券`);
      }
    }
    if (n.kind !== 'supplement' && n.kind !== 'decision') {
      errors.push(`${p}.kind 必须为 supplement 或 decision`);
    } else if (n.kind === 'supplement' && n.decision !== null) {
      errors.push(`${p} 为 supplement 时 decision 必须为 null`);
    } else if (
      n.kind === 'decision' &&
      n.decision !== 'adopt' &&
      n.decision !== 'exclude' &&
      n.decision !== 'undecided'
    ) {
      errors.push(`${p} 为 decision 时 decision 必须为 adopt/exclude/undecided`);
    }
    if (!isValidString(n.text)) errors.push(`${p}.text 必须是字符串`);
    if (!isValidDateTime(n.created_at) || !isValidDateTime(n.updated_at)) {
      errors.push(`${p} 创建或修改时间格式不合法`);
    } else if (Date.parse(n.updated_at) < Date.parse(n.created_at)) {
      errors.push(`${p}.updated_at 不能早于 created_at`);
    }
  });

  return errors;
}

function computeBundleDiff(prev: BacktestBundle | null, next: BacktestBundle): ImportDiffSummary {
  let latestGridDate: string | null = null;
  for (const c of next.comparisons) {
    for (const g of c.grid) {
      if (g.kind === 'week_close' || g.kind === 'baseline') {
        if (!latestGridDate || g.date > latestGridDate) latestGridDate = g.date;
      }
    }
  }

  let adoptedCount = 0;
  for (const b of next.batches) {
    for (const m of b.members) {
      if (m.adopted === true) adoptedCount++;
    }
  }

  let addedWeeks = 0;
  let modifiedHistoryPoints = 0;
  let modifiedMemberRecords = 0;
  const methodChanges: SeriesMethodChange[] = [];
  let methodNoteOnlyChangesCount = 0;

  if (prev) {
    const prevCompById = new Map(prev.comparisons.map((c) => [c.id, c]));
    for (const c of next.comparisons) {
      const pc = prevCompById.get(c.id);
      if (!pc) {
        addedWeeks += c.grid.filter((g) => g.kind === 'week_close').length;
        continue;
      }
      const prevGridDates = new Set(pc.grid.map((g) => g.date));
      const newWeeksInComp = c.grid.filter((g) => g.kind === 'week_close' && !prevGridDates.has(g.date)).length;
      addedWeeks = Math.max(addedWeeks, newWeeksInComp);

      const prevSeriesById = new Map(pc.series.map((s) => [s.id, s]));
      for (const s of c.series) {
        const ps = prevSeriesById.get(s.id);
        if (!ps) continue;
        const prevPointsByDate = new Map(ps.points.map((pt) => [pt.date, pt]));
        for (const pt of s.points) {
          const oldPt = prevPointsByDate.get(pt.date);
          if (oldPt && (oldPt.nav !== pt.nav || oldPt.missing_reason !== pt.missing_reason)) {
            modifiedHistoryPoints++;
          }
        }

        // Detect substantive method changes vs pure note wording changes on the same series ID
        const substantiveFields: Array<[keyof typeof s.method, string]> = [
          ['return_basis', '收益口径'],
          ['initial_stock_ratio', '初始股票比例'],
          ['valuation_rule', '估值与交易规则'],
          ['weight_rule', '权重规则'],
          ['dividend_rule', '分红处理'],
          ['cash_rule', '现金规则'],
          ['fee_rule', '费用假设'],
          ['rebalance_rule', '调仓规则'],
        ];
        const changedFields: string[] = [];
        for (const [field, label] of substantiveFields) {
          if (ps.method[field] !== s.method[field]) {
            changedFields.push(label);
          }
        }
        if (changedFields.length > 0) {
          methodChanges.push({
            comparisonId: c.id,
            seriesId: s.id,
            seriesName: s.name,
            changedFields,
          });
        } else if (ps.method.note !== s.method.note) {
          methodNoteOnlyChangesCount++;
        }
      }
    }

    const prevBatchById = new Map(prev.batches.map((b) => [b.id, b]));
    for (const b of next.batches) {
      const pb = prevBatchById.get(b.id);
      if (!pb) continue;
      const prevMemberBySec = new Map(pb.members.map((m) => [m.security_id, m]));
      for (const m of b.members) {
        const pm = prevMemberBySec.get(m.security_id);
        if (
          pm &&
          (pm.research_decision !== m.research_decision ||
            pm.research_reason !== m.research_reason ||
            pm.adopted !== m.adopted ||
            pm.user_decision_reason !== m.user_decision_reason)
        ) {
          modifiedMemberRecords++;
        }
      }
    }
  }

  return {
    isNewDataset: prev === null,
    previousRevision: prev ? prev.revision : null,
    newRevision: next.revision,
    addedWeeks,
    modifiedHistoryPoints,
    modifiedMemberRecords,
    methodChanges,
    methodNoteOnlyChangesCount,
    latestGridDate,
    accountNames: next.accounts.map((a) => a.name),
    batchCount: next.batches.length,
    securityCount: next.securities.length,
    adoptedCount,
  };
}

function checkHistoryPreservation(prev: BacktestBundle, next: BacktestBundle): string[] {
  const issues: string[] = [];

  const nextSourceIds = new Set(next.sources.map((s) => s.id));
  for (const s of prev.sources) {
    if (!nextSourceIds.has(s.id)) issues.push(`缺少原有来源 ID: ${s.id}`);
  }

  const nextAccountIds = new Set(next.accounts.map((a) => a.id));
  for (const a of prev.accounts) {
    if (!nextAccountIds.has(a.id)) issues.push(`缺少原有账户 ID: ${a.id}`);
  }

  const nextSecMap = new Map(next.securities.map((s) => [s.id, s]));
  for (const sec of prev.securities) {
    const ns = nextSecMap.get(sec.id);
    if (!ns) issues.push(`缺少原有证券 ID: ${sec.id}`);
    else if (ns.code !== sec.code || ns.market !== sec.market) {
      issues.push(`证券 ${sec.id} 的代码或市场被静默改变`);
    }
  }

  const nextBatchMap = new Map(next.batches.map((b) => [b.id, b]));
  for (const b of prev.batches) {
    const nb = nextBatchMap.get(b.id);
    if (!nb) {
      issues.push(`缺少原有批次 ID: ${b.id}`);
      continue;
    }
    if (nb.account_id !== b.account_id) {
      issues.push(`批次 ${b.id} 归属账户被改变`);
    }
    const nextMembers = new Set(nb.members.map((m) => m.security_id));
    for (const m of b.members) {
      if (!nextMembers.has(m.security_id)) {
        issues.push(`批次 ${b.id} 缺少原有成员证券 ${m.security_id}`);
      }
    }
  }

  const nextHoldingIds = new Set(next.holdings_snapshots.map((h) => h.id));
  for (const h of prev.holdings_snapshots) {
    if (!nextHoldingIds.has(h.id)) issues.push(`缺少原有持仓快照 ID: ${h.id}`);
  }

  const nextCompMap = new Map(next.comparisons.map((c) => [c.id, c]));
  for (const c of prev.comparisons) {
    const nc = nextCompMap.get(c.id);
    if (!nc) {
      issues.push(`缺少原有比较组 ID: ${c.id}`);
      continue;
    }
    if (nc.account_id !== c.account_id || nc.batch_id !== c.batch_id) {
      issues.push(`比较组 ${c.id} 归属账户或批次被改变`);
    }
    const nextGridDates = new Set(nc.grid.map((g) => g.date));
    for (const g of c.grid) {
      if (!nextGridDates.has(g.date)) {
        issues.push(`比较组 ${c.id} 缺少原有网格日期 ${g.date}`);
      }
    }
    const nextSeriesMap = new Map(nc.series.map((s) => [s.id, s]));
    for (const s of c.series) {
      const ns = nextSeriesMap.get(s.id);
      if (!ns) issues.push(`比较组 ${c.id} 缺少原有系列 ${s.id}`);
      else if (ns.kind !== s.kind) issues.push(`系列 ${s.id} 的类型被改变`);
    }
  }

  return issues;
}

/**
 * Validates raw JSON text (either a full bundle or a backup) against existing local storage state.
 * Pure function — never mutates storage.
 */
export function validateImportPayload(
  rawText: string,
  existingByDatasetId: Map<string, StoredDatasetRecord>,
  existingNotesByDatasetId: Map<string, LocalNote[]>
): ValidationOutcome {
  const byteSize = new TextEncoder().encode(rawText).byteLength;
  if (byteSize > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      code: 'file_too_large',
      userMessage: '文件超过 10 MB 上限，无法导入，请确认是否选错了文件。',
      technicalDetails: [`文件大小 ${(byteSize / (1024 * 1024)).toFixed(2)} MiB > 10 MiB`],
    };
  }

  const parsed = parseJsonStrict(rawText);
  if (!parsed.ok) {
    return {
      ok: false,
      code: parsed.reason,
      userMessage: '这份文件不是有效的 JSON 数据，原数据未受影响。请交给 Mac 端重新生成。',
      technicalDetails: [parsed.detail],
    };
  }

  const root = parsed.value;
  if (!isPlainObject(root)) {
    return {
      ok: false,
      code: 'schema_error',
      userMessage: '文件格式不匹配，请选择“股池回看”的数据包或备份文件。',
      technicalDetails: ['根节点不是 JSON 对象'],
    };
  }

  // Detect backup format first
  if (root.format === 'jane_backtest_backup') {
    if (root.schema_version !== '1.0.0') {
      return {
        ok: false,
        code: 'unsupported_version',
        userMessage: '这份备份文件的协议版本暂不支持，原数据未受影响。',
        technicalDetails: [`backup schema_version="${String(root.schema_version ?? '')}"`],
      };
    }

    const bErrors: string[] = [];
    checkExactKeys(root, ['format', 'schema_version', 'exported_at', 'bundle', 'local_notes'], 'backup', bErrors);
    if (!isValidDateTime(root.exported_at)) bErrors.push('backup.exported_at 必须是含时区的 ISO 时间');

    const bundleCheck = validateBundleStructureAndSemantics(root.bundle);
    if (bErrors.length > 0 || !bundleCheck.bundle) {
      return {
        ok: false,
        code: bundleCheck.code ?? 'schema_error',
        userMessage: '备份文件结构不完整或已损坏，原数据未受影响。',
        technicalDetails: [...bErrors, ...bundleCheck.errors],
      };
    }

    const noteErrors = validateLocalNotes(root.local_notes, bundleCheck.bundle);
    if (noteErrors.length > 0) {
      return {
        ok: false,
        code: 'semantic_error',
        userMessage: '备份文件中的备注记录存在格式错误，原数据未受影响。',
        technicalDetails: noteErrors,
      };
    }

    const backup = root as unknown as BacktestBackup;
    const contentHash = hashCanonicalJson(backup.bundle);
    const existing = existingByDatasetId.get(backup.bundle.dataset_id) ?? null;
    const existingNotes = existingNotesByDatasetId.get(backup.bundle.dataset_id) ?? [];

    return {
      ok: true,
      kind: 'backup',
      status: existing ? 'restore_overwrite' : 'restore_new',
      backup,
      contentHash,
      diff: computeBundleDiff(existing?.bundle ?? null, backup.bundle),
      existingNotesCount: existingNotes.length,
      backupNotesCount: backup.local_notes.length,
    };
  }

  // Otherwise validate as bundle
  const bundleCheck = validateBundleStructureAndSemantics(root);
  if (!bundleCheck.bundle) {
    return {
      ok: false,
      code: bundleCheck.code ?? 'schema_error',
      userMessage:
        bundleCheck.code === 'unsupported_version'
          ? '这份数据包的协议版本暂不支持，请确认应用与生成脚本版本一致。'
          : '这份数据包存在格式或数据错误，无法导入，原数据未受影响。请交给生成端修复后重导。',
      technicalDetails: bundleCheck.errors.slice(0, 15),
    };
  }

  const bundle = bundleCheck.bundle;
  const contentHash = hashCanonicalJson(bundle);
  const existing = existingByDatasetId.get(bundle.dataset_id) ?? null;

  if (!existing) {
    return {
      ok: true,
      kind: 'bundle',
      status: 'new',
      bundle,
      contentHash,
      diff: computeBundleDiff(null, bundle),
    };
  }

  // Existing dataset checks
  if (existing.data_kind !== bundle.data_kind) {
    return {
      ok: false,
      code: 'data_kind_mismatch',
      userMessage: '演示数据与个人数据不能混在同一数据集中，导入已取消。',
      technicalDetails: [`dataset_id=${bundle.dataset_id} 原为 ${existing.data_kind}，新包为 ${bundle.data_kind}`],
    };
  }

  if (bundle.revision < existing.current_revision) {
    return {
      ok: false,
      code: 'older_revision',
      userMessage: `当前手机里已是更新的版本（第 ${existing.current_revision} 版），无需用较旧的第 ${bundle.revision} 版覆盖。`,
      technicalDetails: [`incoming revision=${bundle.revision} < current revision=${existing.current_revision}`],
    };
  }

  if (bundle.revision === existing.current_revision) {
    if (contentHash === existing.content_hash) {
      return {
        ok: true,
        kind: 'bundle',
        status: 'identical',
        bundle,
        contentHash,
        diff: computeBundleDiff(existing.bundle, bundle),
      };
    }
    return {
      ok: false,
      code: 'revision_conflict',
      userMessage: `这份文件与当前同为第 ${bundle.revision} 版，但内容不同。请让生成端导出更高版本号的更正包。`,
      technicalDetails: [`revision=${bundle.revision} 内容哈希不一致`],
    };
  }

  // Higher revision: check bundle_id reuse with different content
  const previousHashForBundleId = existing.seen_bundle_hashes[bundle.bundle_id];
  if (previousHashForBundleId && previousHashForBundleId !== contentHash) {
    return {
      ok: false,
      code: 'bundle_id_conflict',
      userMessage: '这份文件的快照编号已被旧版本使用，但内容不同。请由生成端重新分配新编号后导出。',
      technicalDetails: [`bundle_id=${bundle.bundle_id} 已存在不同内容`],
    };
  }

  // Protect history from accidental truncation
  const historyIssues = checkHistoryPreservation(existing.bundle, bundle);
  if (historyIssues.length > 0) {
    return {
      ok: false,
      code: 'incomplete_history',
      userMessage: '新版文件缺少之前的历史记录，为避免数据丢失已拦截。请让生成端导出完整历史包。',
      technicalDetails: historyIssues.slice(0, 15),
    };
  }

  return {
    ok: true,
    kind: 'bundle',
    status: 'update',
    bundle,
    contentHash,
    diff: computeBundleDiff(existing.bundle, bundle),
  };
}
