import React, { useState } from 'react';
import { Download, FileUp, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import type { LocalNote, StoredDatasetRecord } from '../types/protocol';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface DataViewProps {
  datasets: StoredDatasetRecord[];
  activeDataset: StoredDatasetRecord;
  notes: LocalNote[];
  isBusy: boolean;
  onSwitchDataset: (datasetId: string) => void;
  onPickFile: () => void;
  onPasteJson: (raw: string) => void;
  onExportBackup: () => void;
  onLoadDemo: () => void;
  onDeleteDataset: (datasetId: string) => Promise<void>;
}

export const DataView: React.FC<DataViewProps> = ({
  datasets,
  activeDataset,
  notes,
  isBusy,
  onSwitchDataset,
  onPickFile,
  onPasteJson,
  onExportBackup,
  onLoadDemo,
  onDeleteDataset,
}) => {
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showManualInstallGuide, setShowManualInstallGuide] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const activeNotesCount = notes.filter((n) => n.dataset_id === activeDataset.dataset_id).length;
  const hasDemo = datasets.some((d) => d.data_kind === 'demo');

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
      {/* Primary Import / Update & Backup Card */}
      <div className="min-w-0 space-y-4 lg:col-span-7">
        <section className="space-y-4 rounded-2xl border border-[#E5E8EE] bg-white p-4 sm:p-5">
          <div>
            <h2 className="text-base font-semibold text-[#111827]">更新数据与备份</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#6B7280]">
              直接选择 Mac 端导出的新版 JSON 文件即可更新当前数据，本机备注不会丢失；也可以导入备份文件做受保护原地恢复。
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={onPickFile}
              disabled={isBusy}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] active:scale-[0.99] disabled:opacity-50"
            >
              <FileUp className="h-4 w-4" aria-hidden="true" />
              <span>导入 / 更新或恢复文件</span>
            </button>

            <button
              type="button"
              onClick={onExportBackup}
              disabled={isBusy}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#D1D5DB] bg-white px-4 text-sm font-medium text-[#111827] transition-colors hover:bg-[#F7F8FA] active:scale-[0.99] disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>导出完整备份</span>
            </button>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowPaste((v) => !v)}
              className="min-h-[40px] text-xs font-medium text-[#4B5563] underline-offset-4 hover:text-[#111827] hover:underline"
            >
              {showPaste ? '收起 JSON 文本粘贴框' : '手机文件管理器找不到文件？改为粘贴 JSON 文本'}
            </button>

            {showPaste && (
              <div className="mt-2 space-y-2 rounded-xl bg-[#F7F8FA] p-3">
                <label htmlFor="data-paste-json" className="block text-xs font-medium text-[#374151]">
                  粘贴完整数据包或备份 JSON
                </label>
                <textarea
                  id="data-paste-json"
                  rows={5}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder='{"format": "jane_backtest_bundle", ...}'
                  className="w-full rounded-xl border border-[#D1D5DB] bg-white p-3 font-num text-xs text-[#111827] focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!pasteText.trim() || isBusy}
                  onClick={() => {
                    onPasteJson(pasteText);
                    setPasteText('');
                  }}
                  className="min-h-[44px] w-full rounded-xl bg-[#111827] text-sm font-medium text-white hover:bg-[#1F2937] disabled:opacity-40"
                >
                  解析并预览
                </button>
              </div>
            )}
          </div>
        </section>

        <section aria-label="策略名称说明" className="min-w-0 space-y-3 break-words rounded-2xl border border-[#E5E8EE] bg-white p-4 text-xs leading-relaxed text-[#4B5563] sm:p-5">
          <h2 className="text-base font-semibold text-[#111827]">策略名称怎么读</h2>
          <p><strong>同仓位买指数：</strong>按股票策略相同的初始股票仓位模拟买指数，其余留现金。例如初始股票仓位为60%，就是60%跟随指数、40%留现金。后续仓位按各自规则变化，并非每天都保持相同仓位。</p>
          <p><strong>指数（满仓）：</strong>直接展示指数本身的涨跌，不另配现金。它与带现金的组合之间的差异，也包含仓位影响。</p>
          <p><strong>指数名称：</strong>“沪深300”和“中证500”是两个不同的指数，都不是上证指数（通常说的“沪指”）。按钮使用简称；是否含分红，以“计算口径与资料来源”的收益口径为准。全收益指数包含分红再投资，价格指数不包含。</p>
          <p><strong>比较基准：</strong>你选来作对照的那条曲线，可以是股票组合、同仓位指数组合或满仓指数。“对比对象 减 比较基准”得到两条曲线的收益差，单位是百分点。</p>
          <p><strong>未采用份额留现金：</strong>未采用股票原本分到的资金留作现金；采用股票保留原始份额，不把这笔现金分给它们。它与“采用名单等权”的区别，是筛掉股票后是否把资金重新分配给留下的股票。</p>
          <p className="text-[#6B7280]">简称只为方便阅读。每条曲线的初始仓位、现金收益、费用和调仓规则，可在第一页展开“计算口径与资料来源”查看。</p>
        </section>

        {/* Dataset Switcher (Personal vs Demo strictly isolated) */}
        <section className="space-y-3 rounded-2xl border border-[#E5E8EE] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#111827]">本机数据集</h2>
            {!hasDemo && (
              <button
                type="button"
                onClick={onLoadDemo}
                className="min-h-[36px] text-xs font-medium text-[#1D4ED8] hover:underline"
              >
                载入虚构演示包
              </button>
            )}
          </div>

          <ul className="divide-y divide-[#F0F2F5]">
            {datasets.map((ds) => {
              const isActive = ds.dataset_id === activeDataset.dataset_id;
              const dsNotesCount = notes.filter((n) => n.dataset_id === ds.dataset_id).length;
              return (
                <li key={ds.dataset_id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSwitchDataset(ds.dataset_id)}
                      className="min-h-[44px] flex-1 text-left"
                    >
                      <p className="text-sm font-semibold text-[#111827]">
                        {ds.data_kind === 'demo' ? '虚构演示数据' : '个人数据'}
                        <span className="ml-2 font-num text-xs font-normal text-[#6B7280]">
                          第 {ds.current_revision} 版
                        </span>
                        {isActive && (
                          <span className="ml-2 text-xs font-medium text-[#1D4ED8]">当前查看</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-[#6B7280]">
                        {ds.bundle.accounts.map((a) => a.name).join('、')}
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-num">{ds.bundle.securities.length} 只股票</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-num">{dsNotesCount} 条本机备注</span>
                      </p>
                    </button>

                    {confirmDeleteId === ds.dataset_id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteDataset(ds.dataset_id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[36px] rounded-lg bg-[#B91C1C] px-2.5 text-xs font-medium text-white"
                        >
                          确认清空
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] rounded-lg border border-[#D1D5DB] px-2.5 text-xs text-[#4B5563]"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(ds.dataset_id)}
                        aria-label={`删除数据集 ${ds.dataset_id}`}
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#9CA3AF] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* Right Column: PWA Install & Privacy */}
      <div className="min-w-0 space-y-4 lg:col-span-5">
        {!isInstalled && (
          <section className="space-y-3 rounded-2xl border border-[#E5E8EE] bg-white p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-[#111827]">添加到手机桌面（PWA）</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#6B7280]">
                  添加到小米手机桌面后可像独立应用一样打开，并支持离线查看已导入的数据。
                </p>
              </div>
            </div>

            {isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="min-h-[44px] w-full rounded-xl bg-[#111827] px-4 text-sm font-medium text-white hover:bg-[#1F2937]"
              >
                立即安装到桌面
              </button>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => setShowManualInstallGuide((v) => !v)}
                  className="min-h-[44px] w-full rounded-xl border border-[#D1D5DB] bg-[#F7F8FA] px-4 text-sm font-medium text-[#111827] hover:bg-[#EEF0F4]"
                >
                  {showManualInstallGuide ? '收起添加步骤' : isIOS ? '查看 Safari 添加步骤' : '查看小米手机添加步骤'}
                </button>
                {showManualInstallGuide && (
                  <div className="mt-2.5 space-y-1.5 rounded-xl bg-[#F7F8FA] p-3 text-xs leading-relaxed text-[#4B5563]">
                    {isIOS ? (
                      <>
                        <p>1. 点击 Safari 底部“分享”按钮。</p>
                        <p>2. 向下滑动，点击“添加到主屏幕”。</p>
                      </>
                    ) : (
                      <>
                        <p>1. 建议用小米手机上的 Chrome 或 Edge 打开本页（小米自带浏览器有时会拦截离线应用）。</p>
                        <p>2. 点击浏览器右上角菜单，选择“添加到主屏幕”或“安装应用”。</p>
                        <p>3. 若桌面未出现图标，请在小米系统设置中允许该浏览器“创建桌面快捷方式”。</p>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        <section className="space-y-2 rounded-2xl border border-[#E5E8EE] bg-white p-4 sm:p-5 text-xs leading-relaxed text-[#6B7280]">
          <div className="flex items-center gap-2 font-semibold text-[#111827]">
            <ShieldCheck className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
            <span>本机隐私与留存说明</span>
          </div>
          <p>
            所有导入的股票名单、收益曲线与 {activeNotesCount} 条本机备注均保存在当前浏览器的本地存储中，不会向任何服务器上传。
          </p>
          <p>
            清理浏览器站点数据、更换浏览器或换手机会清空本机存储，需要转移时点一次“导出完整备份”即可。
          </p>
        </section>
      </div>
    </div>
  );
};
