// 转换器单元验证（W2）
// 运行：node scripts/test-convert.mts   （Node 22+ 原生类型剥离，无需编译）
// 验证：Excel 可被读回且内容一致；待办文本分支；ics 格式合法、时间偏移、转义、跳过脏条目。
import assert from 'node:assert';
import * as XLSX from 'xlsx';
import {
  buildExcelBlob,
  buildTodoText,
  buildIcsText,
  asChatTodos,
  asNoticeEvents,
  asTableRows,
  type ChatTodo,
  type NoticeEvent,
} from '../lib/convert.ts';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✅ ${name}`);
}

// ---------- 1. 表格 → Excel ----------
const rows: unknown[][] = [
  ['节次', '周一', '周二'],
  ['1-2节', '高等数学(下)', '大学英语Ⅳ'],
  ['3-4节', '数据结构', ''],
];
check('asTableRows：合法 rows 原样返回', () => {
  assert.deepEqual(asTableRows({ rows }), rows);
});
check('asTableRows：非法结构返回空数组', () => {
  assert.deepEqual(asTableRows({ rows: 'x' }), []);
  assert.deepEqual(asTableRows(null), []);
});
check('buildExcelBlob：产物可被读回且单元格一致', async () => {
  const blob = buildExcelBlob(rows);
  const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array' });
  const back = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
  assert.deepEqual(back, rows);
});

// ---------- 2. 聊天 → 待办 ----------
check('asChatTodos：提取 todos / 非法输入兜底', () => {
  const todos: ChatTodo[] = [{ task: '交课设', deadline: '12月10日', source: '陈老师' }];
  assert.deepEqual(asChatTodos({ todos }), todos);
  assert.deepEqual(asChatTodos({}), []);
});
check('buildTodoText：含任务/截止/来源', () => {
  const text = buildTodoText([{ task: '交课设', deadline: '12月10日 23:59', source: '陈老师' }]);
  assert.match(text, /- \[ \] 交课设/);
  assert.match(text, /截止：12月10日 23:59/);
  assert.match(text, /来自：陈老师/);
});
check('buildTodoText：空待办输出占位说明', () => {
  assert.match(buildTodoText([]), /未从截图中提取到明确待办/);
});

// ---------- 3. 通知 → ics ----------
check('asNoticeEvents：提取 events / 非法输入兜底', () => {
  const events: NoticeEvent[] = [{ summary: '选课开始', start: '2026-12-08 10:00' }];
  assert.deepEqual(asNoticeEvents({ events }), events);
  assert.deepEqual(asNoticeEvents(null), []);
});
check('buildIcsText：VCALENDAR/VEVENT 结构与时间格式合法', () => {
  const text = buildIcsText([
    { summary: '选课开始', start: '2026-12-08 10:00', end: '2026-12-12 17:00' },
  ]);
  assert.match(text, /BEGIN:VCALENDAR/);
  assert.match(text, /BEGIN:VEVENT/);
  assert.match(text, /DTSTART:20261208T100000/);
  assert.match(text, /DTEND:20261212T170000/);
  assert.match(text, /SUMMARY:选课开始/);
  assert.match(text, /END:VCALENDAR/);
});
check('buildIcsText：未给结束时间默认 +1 小时', () => {
  const text = buildIcsText([{ summary: '分享会', start: '2026-12-06 09:00' }]);
  assert.match(text, /DTEND:20261206T100000/);
});
check('buildIcsText：SUMMARY 中的逗号分号被转义', () => {
  const text = buildIcsText([{ summary: '测试,带;特殊字符', start: '2026-01-01 08:00' }]);
  assert.match(text, /SUMMARY:测试\\,带\\;特殊字符/);
});
check('buildIcsText：start 无法解析的条目被跳过（不产脏事件）', () => {
  const text = buildIcsText([{ summary: '坏数据', start: '不知道' }]);
  assert.ok(!text.includes('BEGIN:VEVENT'));
});

console.log(`\n全部通过：${passed} 项`);
