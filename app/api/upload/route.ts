// F1 · 截图上传：接收 multipart 文件，存入 Supabase Storage，返回存储路径与公网 URL
// 约束：桶已限 10MB、仅 png/jpeg/webp（创建桶时已配置），此处仍显式校验防止错误信息不友好。
import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';

const ALLOWED_MIME = ['image/png', 'image/jpeg', 'image/webp'] as const;
const MAX_SIZE = 10 * 1024 * 1024;

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file');
    const owner = String(formData.get('owner') || '');

    if (!(file instanceof File)) {
      return Response.json({ error: '缺少文件字段 file' }, { status: 400 });
    }
    if (!owner) {
      return Response.json({ error: '缺少匿名库 ID owner' }, { status: 400 });
    }
    if (!ALLOWED_MIME.includes(file.type as (typeof ALLOWED_MIME)[number])) {
      return Response.json({ error: `不支持的文件类型: ${file.type}` }, { status: 400 });
    }
    if (file.size > MAX_SIZE) {
      return Response.json({ error: '文件超过 10MB 上限' }, { status: 400 });
    }

    const ext = EXT_BY_MIME[file.type] ?? 'png';
    const storagePath = `${owner}/${crypto.randomUUID()}.${ext}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    const supabase = getSupabaseAdmin();
    const { error } = await supabase.storage
      .from('screenshots')
      .upload(storagePath, buffer, { contentType: file.type });
    if (error) {
      return Response.json({ error: `Storage 上传失败: ${error.message}` }, { status: 500 });
    }

    const publicUrl = getPublicUrl(storagePath);
    return Response.json({ storagePath, publicUrl });
  } catch (e) {
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 500 });
  }
}

function getPublicUrl(storagePath: string): string {
  const url = process.env.SUPABASE_URL;
  return `${url}/storage/v1/object/public/screenshots/${storagePath}`;
}
