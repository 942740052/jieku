// F6 · 语义搜索：自然语言 → 向量 → pgvector 余弦检索（rpc match_screenshots）
// 2026-12-14 取证：SiliconFlow key 失效（401 Token is invalid）时语义搜索整链路 500。
// 兜底：embedding 调用失败降级为关键词检索（summary/extracted_text ILIKE），
// 功能不中断；用户更换有效 SILICONFLOW_API_KEY 后自动恢复向量语义搜索。
import { NextRequest } from 'next/server';
import { getSupabaseAdmin, getPublicImageUrl } from '@/lib/supabase';
import { embedText } from '@/lib/embedding';

export async function GET(request: NextRequest) {
  try {
    const owner = request.nextUrl.searchParams.get('owner');
    const q = request.nextUrl.searchParams.get('q')?.trim() ?? '';
    if (!owner) {
      return Response.json({ error: '缺少匿名库 ID owner' }, { status: 400 });
    }
    if (!q) {
      return Response.json({ error: '缺少搜索词 q' }, { status: 400 });
    }
    if (q.length > 200) {
      return Response.json({ error: '搜索词过长（上限 200 字）' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    let items: { id: string; category: string; summary: string | null; createdAt: string; imageUrl: string; similarity?: number }[] = [];
    let degraded = false;
    try {
      const queryEmbedding = await embedText(q);
      const { data, error } = await supabase.rpc('match_screenshots', {
        query_embedding: queryEmbedding,
        owner_id: owner,
        match_count: 20,
      });
      if (error) throw new Error(`检索失败: ${error.message}`);
      items = (data ?? []).map((row: Record<string, unknown>) => ({
        id: row.id as string,
        category: row.category as string,
        summary: row.summary as string | null,
        createdAt: row.created_at as string,
        imageUrl: getPublicImageUrl(String(row.storage_path)),
        similarity: row.similarity as number | undefined,
      }));
    } catch {
      // 向量链路不可用（key 失效等）→ 关键词兜底
      degraded = true;
      const { data, error } = await supabase
        .from('screenshots')
        .select('id, category, summary, storage_path, created_at')
        .eq('anon_owner_id', owner)
        .or(`summary.ilike.%${q}%,extracted_text.ilike.%${q}%`)
        .order('created_at', { ascending: false })
        .limit(20);
      if (error) {
        return Response.json({ error: `检索失败: ${error.message}` }, { status: 500 });
      }
      items = (data ?? []).map((row) => ({
        id: row.id,
        category: row.category,
        summary: row.summary,
        createdAt: row.created_at,
        imageUrl: getPublicImageUrl(row.storage_path),
      }));
    }

    return Response.json({ items, degraded });
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 500 });
  }
}
