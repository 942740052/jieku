// 临时 E2E：双采样择优上线后的最终验证（跑完即删）
import { readFileSync } from 'node:fs';

const IMG = 'c:/Users/ASUS/OneDrive/文档/Tencent Files/942740052/nt_qq/nt_data/Pic/2026-12/Ori/b9626e9a05d54a71a78ba23e79148068.jpg';
const BASE = 'https://jieku-app.traesite.cn';
const OWNER = 'e2e-best2-test';

const buf = readFileSync(IMG);
const fd = new FormData();
fd.append('file', new Blob([buf], { type: 'image/jpeg' }), 'timetable.jpg');
fd.append('owner', OWNER);
const up = await (await fetch(`${BASE}/api/upload`, { method: 'POST', body: fd })).json();
const an = await (await fetch(`${BASE}/api/analyze`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ storagePath: up.storagePath, owner: OWNER }),
})).json();
console.log('id:', an.id);
const KEY = process.env.SUPABASE_SECRET_KEY;
const HEADERS = { apikey: KEY, Authorization: `Bearer ${KEY}` };
for (let i = 0; i < 35; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  const rec = await (await fetch(
    `https://trdcuujmpzzcdnwmxhqb.supabase.co/rest/v1/screenshots?id=eq.${an.id}&select=category,structured`,
    { headers: HEADERS },
  )).json();
  const row = rec[0];
  if (!row || row.category === 'pending') continue;
  const rows = (row.structured ?? {}).rows ?? [];
  rows.forEach((r, i) => console.log(` r${i}:`, JSON.stringify(r).slice(0, 210)));
  break;
}
process.exit(0);
