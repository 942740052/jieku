// 线上异步 E2E 干净版：node 单进程完成 上传→analyze→轮询→终态校验
import fs from 'node:fs';
const BASE = 'https://jieku-app.traesite.cn';
const KEY = process.env.SUPABASE_SECRET_KEY;
const OWNER = 'prod-v2-clean-' + Date.now();

const img = fs.readFileSync('d:/trae-active/TRAE AI全国大学生创造力大赛/model-test/screenshots/03-notice.png');
const fd = new FormData();
fd.append('file', new Blob([img], { type: 'image/png' }), '03-notice.png');
fd.append('owner', OWNER);

const upRes = await fetch(`${BASE}/api/upload`, { method: 'POST', body: fd });
const up = await upRes.json();
console.log('上传 HTTP', upRes.status, 'storagePath:', up.storagePath);

const t0 = Date.now();
const anRes = await fetch(`${BASE}/api/analyze`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ storagePath: up.storagePath, owner: OWNER }),
});
const an = await anRes.json();
console.log('analyze HTTP', anRes.status, `耗时 ${Date.now() - t0}ms`, 'category:', an.category, 'id:', an.id);

let terminal = null;
for (let i = 0; i < 20; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  const q = await fetch(
    `https://trdcuujmpzzcdnwmxhqb.supabase.co/rest/v1/screenshots?id=eq.${an.id}&select=category,summary,structured,embedding`,
    { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } },
  );
  const row = (await q.json())[0];
  console.log(`轮询${i + 1}: ${row.category} | ${row.summary}`);
  if (row.category !== 'pending') { terminal = row; break; }
}
if (terminal) {
  console.log('events:', JSON.stringify(terminal.structured?.events ?? null));
  console.log('embedding 维度:', terminal.embedding ? JSON.parse(terminal.embedding).length : 'null');
} else {
  console.log('超时未到终态');
}
