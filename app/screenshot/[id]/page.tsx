// F4 · 截图详情页：拍立得大图 + 库库划重点 + 一键转换入口 + 折叠原文
// 服务端组件：直接以 secret 密钥读库（绕过 RLS），浏览器不经手密钥。
// instant=false：本页按请求动态渲染（每个 id 实时读库），不做预渲染。
// 可爱风改版（V0.3.1）：识别原文不再裸铺，改为「库库划重点」提炼卡（本地生成，不调模型）+ 折叠原文。
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSupabaseAdmin, getPublicImageUrl } from '@/lib/supabase';
import { buildDigest, type DigestItem } from '@/lib/digest';
import ConvertButtons from './convert-buttons';
import AutoRefresh from './auto-refresh';

export const instant = false;

const CATEGORY_LABEL: Record<string, string> = {
  table: '🧾 表格',
  chat: '💬 聊天',
  notice: '📣 通知',
  other: '🎀 其他',
  pending: '🍳 识别中',
  failed: '😵 识别失败',
};

const CATEGORY_STYLE: Record<string, string> = {
  table: 'bg-[#E3EDFF] text-[#4A6CF7]',
  chat: 'bg-[#DDF5EB] text-[#34B98A]',
  notice: 'bg-[#FFF0D4] text-[#C77B00]',
  other: 'bg-[#EFE7FA] text-[#8A66C9]',
  pending: 'bg-[#EDE3FA] text-[#8A66C9]',
  failed: 'bg-[#FFE3E3] text-[#D9534F]',
};

function DigestCard({ items }: { items: DigestItem[] }) {
  return (
    <div className="k-digest">
      {items.map((item, i) => (
        <div key={i} className="k-digest-item">
          <span className={`k-digest-tag ${item.tagColor}`}>{item.tag}</span>
          {item.strong && <b className="text-[color:var(--foreground)] whitespace-nowrap">{item.strong}</b>}
          <span>{item.text}</span>
        </div>
      ))}
    </div>
  );
}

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
  const digest = buildDigest(data.category, structured, data.extracted_text ?? '');

  return (
    <div className="flex-1 w-full">
      <header className="sticky top-0 z-10 bg-[#fff8ee]/85 backdrop-blur k-header-line">
        <div className="max-w-5xl mx-auto px-6 h-[68px] flex items-center gap-3">
          <Link
            href="/"
            className="text-sm text-[color:var(--ink-soft)] hover:text-[color:var(--pink-deep)] transition-colors"
          >
            ← 回到库库
          </Link>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-8">
        <div className="grid md:grid-cols-2 gap-8 items-start">
          {/* 左：拍立得大图 */}
          <div className="relative bg-white rounded-[18px] p-3.5 pb-9 shadow-[0_10px_26px_rgba(91,75,73,0.14)] -rotate-1">
            <span className="k-tape butter" style={{ left: '12%', width: 74, height: 22, ['--tr' as string]: '-6deg' }} aria-hidden />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl}
              alt={data.summary ?? '截图'}
              className="w-full rounded-[10px]"
            />
            <p className="absolute bottom-2 left-0 right-0 text-center text-xs text-[color:var(--ink-soft)]">
              📷 拍立得 · 原图
            </p>
          </div>

          {/* 右：AI 识别结果 */}
          <div className="space-y-5">
            <div>
              <div className="flex items-center gap-2.5">
                <span
                  className={`inline-block text-xs px-3 py-1 rounded-full -rotate-2 ${CATEGORY_STYLE[data.category] ?? CATEGORY_STYLE.other}`}
                >
                  {CATEGORY_LABEL[data.category] ?? '🎀 其他'}
                </span>
                <p className="text-xs text-[color:var(--ink-soft)]">
                  归档于 {new Date(data.created_at).toLocaleString('zh-CN', { hour12: false })}
                </p>
              </div>
              <h1 className="mt-2.5 text-xl font-medium leading-relaxed">
                {data.summary || '（无摘要）'}
              </h1>
              {/* 异步识别：识别中每 3s 自动刷新本页直至终态 */}
              {data.category === 'pending' && <AutoRefresh />}
              {data.category === 'failed' && (
                <p className="mt-2 text-xs text-red-500">😵 识别失败了，可以在首页删除后重新投喂一次</p>
              )}
            </div>

            {/* 一键转换（F5） */}
            <ConvertButtons
              category={data.category}
              structured={structured}
              extractedText={data.extracted_text ?? ''}
            />

            {/* 库库划重点：本地提炼，原文随时可查 */}
            {data.category !== 'pending' && data.category !== 'failed' && (
              <div>
                <h2 className="text-sm font-medium mb-2 flex items-center gap-1.5">
                  🍬 库库划重点
                  <span className="font-normal text-xs text-[color:var(--ink-soft)]">
                    （从识别数据里提炼，原文随时可查）
                  </span>
                </h2>
                <DigestCard items={digest} />
              </div>
            )}

            {/* 识别文本：默认折叠，保真展示 */}
            {data.extracted_text && (
              <details className="k-details">
                <summary>📜 看原文（AI 识别的截图全文）</summary>
                <div className="k-paper mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap">
                  {data.extracted_text}
                </div>
              </details>
            )}

            {/* 结构化数据：默认折叠 */}
            {Object.keys(structured).length > 0 && (
              <details className="k-details">
                <summary>🧩 结构化数据（JSON）</summary>
                <pre className="text-xs text-[#6e5d5a] bg-white border border-[var(--pink-soft)] rounded-2xl p-4 max-h-72 overflow-auto font-mono mt-2">
                  {JSON.stringify(structured, null, 2)}
                </pre>
              </details>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
