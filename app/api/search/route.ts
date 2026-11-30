// F6 · 语义搜索：自然语言 → 向量 → pgvector 余弦检索（rpc match_screenshots）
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

    const queryEmbedding = await embedText(q);

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.rpc('match_screenshots', {
      query_embedding: queryEmbedding,
      owner_id: owner,
      match_count: 20,
    });
    if (error) {
      return Response.json({ error: `检索失败: ${error.message}` }, { status: 500 });
    }

    return Response.json({
      items: (data ?? []).map((row: Record<string, unknown>) => ({
        id: row.id,
        category: row.category,
        summary: row.summary,
        createdAt: row.created_at,
        imageUrl: getPublicImageUrl(String(row.storage_path)),
        similarity: row.similarity,
      })),
    });
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 500 });
  }
}
