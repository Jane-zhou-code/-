import React, { useState } from 'react';
import { FileUp, PlayCircle, ShieldCheck } from 'lucide-react';

interface WelcomeScreenProps {
  onPickFile: () => void;
  onPasteJson: (raw: string) => void;
  onStartDemo: () => void;
  isBusy: boolean;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  onPickFile,
  onPasteJson,
  onStartDemo,
  isBusy,
}) => {
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-center px-5 py-10 lg:px-8">
      <div className="grid items-center gap-10 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <p className="text-xs font-medium text-[#1D4ED8]">个人股池策略对比查看器</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#111827] sm:text-4xl [text-wrap:balance]">
            股池回看
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-[#4B5563]">
            一次导入 Mac 端整理好的完整数据包，在手机上直接看清不同策略的走势、收益与周收盘回撤差异；换新版文件即可更新，不覆盖本机备注。
          </p>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={onPickFile}
              disabled={isBusy}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-6 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#1E40AF] active:scale-[0.99] disabled:opacity-50"
            >
              <FileUp className="h-4 w-4" aria-hidden="true" />
              <span>导入我的数据文件</span>
            </button>
            <button
              type="button"
              onClick={onStartDemo}
              disabled={isBusy}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#D1D5DB] bg-white px-6 text-sm font-medium text-[#111827] transition-colors hover:bg-[#F3F5F8] active:scale-[0.99] disabled:opacity-50"
            >
              <PlayCircle className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
              <span>先体验演示数据</span>
            </button>
          </div>

          <div className="mt-4">
            <button
              type="button"
              onClick={() => setShowPaste((v) => !v)}
              className="min-h-[44px] text-xs font-medium text-[#4B5563] underline-offset-4 hover:text-[#111827] hover:underline"
            >
              {showPaste ? '收起文本粘贴入口' : '手机文件管理器不好找？改为粘贴 JSON 文本导入'}
            </button>

            {showPaste && (
              <div className="mt-2 space-y-2 rounded-2xl border border-[#E5E8EE] bg-white p-4">
                <label htmlFor="welcome-paste-json" className="block text-xs font-medium text-[#374151]">
                  粘贴完整 JSON 数据包或备份内容
                </label>
                <textarea
                  id="welcome-paste-json"
                  rows={5}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder='{"format": "jane_backtest_bundle", ...}'
                  className="w-full rounded-xl border border-[#D1D5DB] bg-[#F7F8FA] p-3 font-num text-xs text-[#111827] focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!pasteText.trim() || isBusy}
                  onClick={() => onPasteJson(pasteText)}
                  className="min-h-[44px] w-full rounded-xl bg-[#111827] text-sm font-medium text-white hover:bg-[#1F2937] disabled:opacity-40"
                >
                  解析并预览导入
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="space-y-4 rounded-2xl border border-[#E5E8EE] bg-white p-6">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#1D4ED8]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-[#111827]">仅在当前设备本地保存</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#6B7280]">
                  不上传服务器、不接入券商账号、不消耗行情或模型接口。演示数据与个人数据相互隔离，不会混淆。
                </p>
              </div>
            </div>

            <div className="border-t border-[#F0F2F5] pt-4 text-xs leading-relaxed text-[#4B5563]">
              <p className="font-medium text-[#111827]">日常使用只需两步</p>
              <p className="mt-1">1. 在“策略对比”一键切换采用、送筛与大盘指数的同期周线差异。</p>
              <p className="mt-1">2. 以后收到新版 JSON，在“数据备份”里再次导入即可自动更新。</p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
};
