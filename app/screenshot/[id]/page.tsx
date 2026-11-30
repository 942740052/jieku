// F4 · 截图详情页：大图 + AI 识别结果 + 一键转换入口（W2 实现转换，本页先做信息展示与入口占位）
// 服务端组件：直接以 secret 密钥读库（绕过 RLS），浏览器不经手密钥。
// instant=false：本页按请求动态渲染（每个 id 实时读库），不做预渲染。
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSupabaseAdmin, getPublicImageUrl } from '@/lib/supabase';
import ConvertButtons from './convert-buttons';
import AutoRefresh from './auto-refresh';

export const instant = false;

const CATEGORY_LABEL: Record<string, string> = {
  table: '表格',
  chat: '聊天',
  notice: '通知',
  other: '其他',
  pending: '识别中',
  failed: '识别失败',
};

export default async function ScreenshotDetail(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;

  // 校验 UUID 形态，非法直接 404（避免无意义查询）
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('screenshots')
    .select('id, category, summary, extracted_text, structured, storage_path, created_at')
    .eq('id', id)
    .single();

  if (error || !data) notFound();

  const imageUrl = getPublicImageUrl(data.storage_path);
  const structured = data.structured ?? {};

  return (
    <div className="flex-1 w-full">
      <header className="sticky top-0 z-10 bg-white/85 backdrop-blur border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center gap-3">
          <Link href="/" className="text-sm text-slate-500 hover:text-[#4a6cf7]">
            ← 返回截库
          </Link>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-8">
        <div className="grid md:grid-cols-2 gap-6 items-start">
          {/* 左：大图 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl}
            alt={data.summary ?? '截图'}
            className="w-full rounded-xl border border-slate-200 shadow-sm"
          />

          {/* 右：AI 识别结果 */}
          <div className="space-y-5">
            <div>
              <span
                className={`inline-block text-xs px-2 py-0.5 rounded-full ${
                  data.category === 'pending'
                    ? 'bg-violet-50 text-violet-600'
                    : data.category === 'failed'
                      ? 'bg-red-50 text-red-600'
                      : 'bg-blue-50 text-blue-600'
                }`}
              >
                {CATEGORY_LABEL[data.category] ?? '其他'}
              </span>
              <p className="mt-1 text-xs text-slate-400">
                归档于 {new Date(data.created_at).toLocaleString('zh-CN', { hour12: false })}
              </p>
              <h1 className="mt-2 text-lg font-semibold leading-snug">{data.summary || '（无摘要）'}</h1>
              {/* 异步识别：识别中每 3s 自动刷新本页直至终态 */}
              {data.category === 'pending' && <AutoRefresh />}
              {data.category === 'failed' && (
                <p className="mt-2 text-xs text-red-500">识别失败，可在首页删除后重新上传</p>
              )}
            </div>

            {/* 一键转换（F5） */}
            <ConvertButtons category={data.category} structured={structured} />

            {/* 识别文本 */}
            {data.extracted_text && (
              <div>
                <h2 className="text-sm font-medium text-slate-700 mb-2">识别内容</h2>
                <p className="text-sm text-slate-600 whitespace-pre-wrap leading-relaxed bg-white border border-slate-200 rounded-xl p-4 max-h-72 overflow-y-auto">
                  {data.extracted_text}
                </p>
              </div>
            )}

            {/* 结构化数据 */}
            {Object.keys(structured).length > 0 && (
              <div>
                <h2 className="text-sm font-medium text-slate-700 mb-2">结构化数据</h2>
                <pre className="text-xs text-slate-600 bg-white border border-slate-200 rounded-xl p-4 max-h-72 overflow-auto font-mono">
                  {JSON.stringify(structured, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
