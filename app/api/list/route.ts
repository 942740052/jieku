// F3 · 卡片流数据：按匿名库 ID 查询截图列表（时间倒序），支持分类筛选
import { NextRequest } from 'next/server';
import { getSupabaseAdmin, getPublicImageUrl } from '@/lib/supabase';

export async function GET(request: NextRequest) {
  try {
    const owner = request.nextUrl.searchParams.get('owner');
    const category = request.nextUrl.searchParams.get('category');
    if (!owner) {
      return Response.json({ error: '缺少匿名库 ID owner' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    let query = supabase
      .from('screenshots')
      .select('id, category, summary, storage_path, created_at')
      .eq('anon_owner_id', owner)
      .order('created_at', { ascending: false })
      .limit(200);
    if (category && ['table', 'chat', 'notice', 'other'].includes(category)) {
      query = query.eq('category', category);
    }

    const { data, error } = await query;
    if (error) {
      return Response.json({ error: `查询失败: ${error.message}` }, { status: 500 });
    }

    return Response.json({
      items: (data ?? []).map((row) => ({
        id: row.id,
        category: row.category,
        summary: row.summary,
        createdAt: row.created_at,
        imageUrl: getPublicImageUrl(row.storage_path),
      })),
    });
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 500 });
  }
}
