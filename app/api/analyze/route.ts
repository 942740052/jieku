// F2 · AI 识别归档（异步化版本，修复线上网关 504）
// 流程：请求到达 → 立即写入 pending 占位行并秒回 → 后台完成识别/写库/向量化 → 前端轮询看到终态。
// 状态约定（category 哨兵值）：pending = 识别中；failed = 识别失败；其余为真实分类。
// 设计原因：同步等待视觉模型 10–30s（429 退避时更久）会超过部署网关的请求时限，评审上传会 504；
// 后台继续处理依赖 FunctionWeb 常驻 Node 进程（非请求生命周期），跨实例状态统一落 Postgres。
import { NextRequest } from 'next/server';
import { getSupabaseAdmin, getPublicImageUrl } from '@/lib/supabase';
import { analyzeScreenshot } from '@/lib/vision';
import { embedText, buildEmbeddingInput } from '@/lib/embedding';

export async function POST(request: NextRequest) {
  try {
    const { storagePath, owner } = (await request.json()) as {
      storagePath?: string;
      owner?: string;
    };
    if (!storagePath || !owner) {
      return Response.json({ error: '缺少 storagePath 或 owner' }, { status: 400 });
    }

    const imageUrl = getPublicImageUrl(storagePath);

    // 1. 立即写占位行并返回（秒回，避免网关超时）
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('screenshots')
      .insert({
        anon_owner_id: owner,
        storage_path: storagePath,
        category: 'pending',
        summary: 'AI 识别中…',
        extracted_text: '',
        structured: {},
      })
      .select('id, category, summary, storage_path, created_at')
      .single();
    if (error) {
      return Response.json({ error: `入库失败: ${error.message}` }, { status: 500 });
    }

    // 2. 后台识别（不阻塞响应）。任何失败都如实落到行状态，不静默。
    void processAnalysis(supabase, {
      id: data.id,
      storagePath,
      imageUrl,
    }).catch(() => {}); // 错误已在行状态中体现，这里兜底防未捕获拒绝

    return Response.json({
      id: data.id,
      category: data.category,
      summary: data.summary,
      storagePath: data.storage_path,
      createdAt: data.created_at,
      imageUrl,
    });
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 500 });
  }
}

type SupabaseAdmin = ReturnType<typeof getSupabaseAdmin>;

async function processAnalysis(
  supabase: SupabaseAdmin,
  job: { id: string; storagePath: string; imageUrl: string },
): Promise<void> {
  const fail = async (summary: string) => {
    await supabase.from('screenshots').update({ category: 'failed', summary }).eq('id', job.id);
  };
  try {
    // 拉取图片
    const imgRes = await fetch(job.imageUrl);
    if (!imgRes.ok) {
      await fail(`图片拉取失败（HTTP ${imgRes.status}），请删除后重传`);
      return;
    }
    const mime = imgRes.headers.get('content-type')?.split(';')[0] || 'image/png';
    const base64 = Buffer.from(await imgRes.arrayBuffer()).toString('base64');

    // 调视觉模型（含解析失败重试与 429 退避降级）
    const outcome = await analyzeScreenshot(base64, mime);

    // 更新为终态
    const { error: upErr } = await supabase
      .from('screenshots')
      .update({
        category: outcome.result.category,
        summary: outcome.result.summary,
        extracted_text: outcome.result.extractedText,
        structured: outcome.result.structured,
      })
      .eq('id', job.id);
    if (upErr) {
      await fail(`识别结果入库失败: ${upErr.message}`);
      return;
    }

    // F6 · 生成语义向量：失败不影响归档与展示，仅缺搜索索引
    try {
      const embedding = await embedText(
        buildEmbeddingInput(outcome.result.summary, outcome.result.extractedText),
      );
      await supabase.from('screenshots').update({ embedding }).eq('id', job.id);
    } catch {
      // 向量化失败保持行状态不变（内容已可浏览），仅搜索暂不可命中
    }
  } catch (e) {
    await fail(`AI 识别失败：${String(e instanceof Error ? e.message : e).slice(0, 120)}，请删除后重传`);
  }
}
