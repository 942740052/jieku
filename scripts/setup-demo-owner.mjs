// 建立 demo 演示库：线上上传三类截图，等待全部识别终态
import fs from 'node:fs';
const BASE = 'https://jieku-app.traesite.cn';
const KEY = process.env.SUPABASE_SECRET_KEY;
const OWNER = 'demo';
const DIR = 'd:/trae-active/TRAE AI全国大学生创造力大赛/model-test/screenshots/';
const FILES = ['01-timetable.png', '02-chat.png', '03-notice.png'];

const ids = [];
for (const f of FILES) {
  const img = fs.readFileSync(DIR + f);
  const fd = new FormData();
  fd.append('file', new Blob([img], { type: 'image/png' }), f);
  fd.append('owner', OWNER);
  const up = await (await fetch(`${BASE}/api/upload`, { method: 'POST', body: fd })).json();
  const an = await (await fetch(`${BASE}/api/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ storagePath: up.storagePath, owner: OWNER }),
  })).json();
  ids.push(an.id);
  console.log(`${f} → ${an.id} (pending)`);
}

for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  const q = await fetch(
    `https://trdcuujmpzzcdnwmxhqb.supabase.co/rest/v1/screenshots?id=in.(${ids.join(',')})&select=category,summary`,
    { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } },
  );
  const rows = await q.json();
  const done = rows.every((r) => r.category !== 'pending');
  console.log(`轮询${i + 1}: ${rows.map((r) => r.category).join(' / ')}`);
  if (done) {
    rows.forEach((r) => console.log('终态:', r.category, '|', r.summary));
    break;
  }
}
