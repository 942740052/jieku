// 视觉模型抽象层（VisionProvider）
// 设计意图：业务侧只依赖 analyzeScreenshot()，厂商/模型通过环境变量切换
// （VISION_PROVIDER=ZHIPU / VISION_MODEL=glm-4v-flash），业务代码不感知厂商。
// 已知模型输出缺陷的兜底：部分模型会在 JSON 字符串内输出未转义控制符
// （实测 glm-4.1v-thinking-flash 输出原始制表符、glm-4.6v-flash 输出原始换行符），
// 统一走 JSON 容错修复后再解析，保证可切换性。
// 另两类实测缺陷（2026-11-30 线上取证）：
// 1. 输出截断：glm-4v-flash max_tokens 上限 1024（显式传更大值 API 报错 1210），
//    长表格 JSON 超限时 finish_reason=length 被截断 → 解析失败 → 截断修复器回溯闭合兜底；
// 2. 偶发输出数组（```json\n[{...}]）而非单对象 → 解析后归一化取含 category 的元素。
// 2026-12-01 取证新增三类（均已有确定性兜底，见 normalizeStructured / normalizeTableRows）：
// 3. rows 被多套一层壳：structured: { table: { rows } } → 详情页"无表格数据"；
// 4. 行宽漂移：某格被拆成多格 → Excel 导出整列右移溢出；
// 5. 通知 events 的 start/end 全空 → "下载日历"生成空日程（convert.ensureNoticeEvents 兜底）。

import { normalizeTableRows, buildTableRowsFromCells, tableQualityScore } from './convert';
import sharp from 'sharp';

export type ScreenshotCategory = 'table' | 'chat' | 'notice' | 'other';

export interface VisionResult {
  category: ScreenshotCategory;
  summary: string;
  extractedText: string;
  structured: object;
}

export interface VisionUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

export interface AnalyzeOutcome {
  result: VisionResult;
  raw: string;
  latencyMs: number;
  usage: VisionUsage | null;
}

const ANALYZE_PROMPT = `你是截图归档助手。请分析这张截图，严格只输出一个 JSON 对象（不要任何额外文字或 markdown 代码块），字段如下：
{
  "category": "table | chat | notice | other",
  "summary": "一句话中文摘要（不超过30字）",
  "extracted_text": "截图中全部关键文本内容，用一段完整文本表示，尽量保留原始信息",
  "structured": {}
}
structured 字段要求：
- 表格类（table）：输出 {"headers": ["第1列列头原文", ...], "row_labels": ["第1行首列原文", ...], "cells": [{"r": 行号, "c": 列号, "text": "该格完整内容"}]}。这是坐标式表格，规则（严格遵守）：
  1. headers：逐格照抄列头文字，**第一列（节次/时间列）的列头也必须照抄**（如"节次 周一 周二 周三 周四 周五"），列数以图中实际列头为准；
  2. row_labels：照抄每行第一列（节次/时间列）的值，**必须保留原始完整格式**（如"1-2节 08:00"，禁止缩写成"1"或"1-2"），行数以图中实际数据行为准；
  2b. 教师姓名与教室号逐字照抄：姓名两三个字极易认错（姜鸿≠董荣昌），教室号字母数字易混（IA313≠1A313、ZA308≠2A308），看不清就照字形抄，禁止按常见词"猜"成顺字形；
  3. cells：从第一行数据起，逐行逐格看图。每个非空格子输出一条 {"r": 数据行下标(从0起), "c": 列下标(从0起,首列=0), "text": "格内全部内容合并为一个字符串"}；空格子不输出任何记录；
  4. 写 c 之前必须先看该格正上方的列头是星期几/哪一列——先定位列头再写坐标，严禁按"下一个格子"的惯性顺延；
  5. 遇到空格子直接跳过，禁止把后面格子的内容挪到前面的空位；
  6. 一格内有多行内容（课程/教室/周次）全部合并进同一个 text；
  7. 只抄图中实际存在的内容，禁止推测补全；输出前自查：每条 cells 的 c 与该格列头是否对应。
- 聊天类（chat）：输出 {"messages": [{"speaker": "...", "content": "...", "time": "..."}], "todos": [{"task": "需要人做的事，祈使句短句", "deadline": "截图中的截止时间原文，没有则空字符串", "source": "来自哪条消息的说话人"}]}，todos 只提取明确需要行动的事项（通知、任务、提醒），闲聊不要进 todos，没有则输出 []；source 必须是发言人名字/昵称，禁止填"聊天""群聊"等泛词；deadline 只能取自截图内出现的文字；
- 通知类（notice）：输出 {"title": "...", "events": [{"summary": "事项名", "start": "YYYY-MM-DD HH:mm", "end": "YYYY-MM-DD HH:mm"}], "deadlines": ["原文摘录"]}，start/end 用 24 小时制 ISO 格式；正文里出现的每个时间段必须单独成一条 event 且 start/end 尽量齐全（如"第一轮 12月8日10:00 至 12月12日17:00"是一条 event），禁止把有时间的内容输出成空字符串；确实无时间才允许 ""；截图未给日期的部分按上下文推断补全年份日期，无法推断的字段输出空字符串；
- 其他（other）：输出 {}`;

// ---------- JSON 容错修复 ----------
// 逐字符状态机：仅在字符串内部将裸控制字符替换为转义形式，
// 字符串外的格式空白保持原样（区别于整体替换，避免破坏 JSON 结构）。
function sanitizeJsonControlChars(text: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString && ch === '\\') {
      // 保留转义序列原样
      out += ch + (text[i + 1] ?? '');
      i++;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString && ch.charCodeAt(0) < 0x20) {
      if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      // 其余控制字符丢弃
      continue;
    }
    out += ch;
  }
  return out;
}

// ---------- 坐标式表格重建 ----------
// buildTableRowsFromCells 在 lib/convert.ts（纯函数，与 normalizeTableRows 同居一处）。
// 取证背景（2026-12-03）：模型逐行抄二维数组时，遇到空格会"惯性顺延"把后续内容左移一格
// （课表 3-4节 周三空 → 操作系统被顶到周三列），缩略图场景整列错位更严重。
// 提示词已改为坐标式输出（cells 带 r/c，格子自描述，左移结构性不可能），此处优先重建；
// 旧格式（rows 二维数组）仍被接受作为兜底——模型偶发不按新格式输出。

export function parseVisionJson(text: string): object | null {
  const stripped = text.trim().replace(/^```(json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(stripped);
  } catch {
    try {
      return JSON.parse(sanitizeJsonControlChars(stripped));
    } catch {
      // 最终兜底：输出被 max_tokens 截断时回溯闭合，尽量抢救已生成的内容
      return repairTruncatedJson(stripped);
    }
  }
}

// ---------- 截断修复器 ----------
// 单遍扫描记录每个前缀位置的括号栈与字符串状态；从最长前缀往回找第一个可闭合点，
// 剥掉悬挂的逗号/冒号后补齐未闭合括号。例：`{"rows": [["a","b"],` → `{"rows": [["a","b"]]}`。
function repairTruncatedJson(text: string): object | null {
  const n = text.length;
  const stackAt: string[][] = new Array(n + 1);
  const inStrAt: boolean[] = new Array(n + 1);
  let stack: string[] = [];
  let inStr = false;
  let esc = false;
  for (let i = 0; i <= n; i++) {
    stackAt[i] = stack;
    inStrAt[i] = inStr;
    if (i === n) break;
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') {
      inStr = true;
    } else if (ch === '{' || ch === '[') {
      stack = [...stack, ch];
    } else if (ch === '}' || ch === ']') {
      stack = stack.slice(0, -1);
    }
  }
  for (let j = n; j >= 0; j--) {
    if (inStrAt[j]) continue; // 截断点落在字符串内，此前的完整前缀再往回找
    let prefix = text.slice(0, j).replace(/[\s,]*$/, '');
    // 冒号后悬挂（如 `{"a":`）也剥掉，避免闭合后非法
    prefix = prefix.replace(/:$/, '');
    if (!prefix) continue;
    const closers = [...stackAt[j]].reverse().map((b) => (b === '{' ? '}' : ']')).join('');
    try {
      const parsed = JSON.parse(prefix + closers);
      if (parsed && typeof parsed === 'object') return parsed as object;
    } catch {
      // 该截断点不可闭合，继续回溯
    }
  }
  return null;
}

// ---------- 厂商实现登记 ----------
// 新增厂商：在此登记一个实现（buildRequest + endpoint + apiKeyEnv），业务零改动。
interface ProviderImpl {
  endpoint: string;
  apiKeyEnv: string;
  buildRequest: (model: string, imageDataUrl: string, prompt: string) => object;
}

const providers: Record<string, ProviderImpl> = {
  ZHIPU: {
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    apiKeyEnv: 'ZHIPU_API_KEY',
    buildRequest(model, imageDataUrl, prompt) {
      return {
        model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: imageDataUrl } },
              { type: 'text', text: prompt },
            ],
          },
        ],
        temperature: 0.1, // 归档任务要求稳定输出
      };
    },
  },
  // OpenAI 兼容通用网关（OpenCode / NewAPI 中转站等）：请求体与 ZHIPU 相同
  // （image_url content 即 OpenAI 多模态格式），只差 endpoint 和 key 的环境变量名。
  // 配置：VISION_PROVIDER=OPENAI_COMPAT + VISION_BASE_URL + VISION_API_KEY + VISION_MODEL
  OPENAI_COMPAT: {
    endpoint: `${(process.env.VISION_BASE_URL ?? '').replace(/\/+$/, '')}/chat/completions`,
    apiKeyEnv: 'VISION_API_KEY',
    buildRequest(model, imageDataUrl, prompt) {
      return {
        model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: imageDataUrl } },
              { type: 'text', text: prompt },
            ],
          },
        ],
        temperature: 0.1,
      };
    },
  },
};

// ---------- 统一入口 ----------
// 实测两类瞬时失败需要重试：解析失败（截断/偶发损坏，修复器兜底后再试 1 次）；
// glm-4.6v-flash 免费档 429 限流较频繁（最多 3 次、指数退避 5s/10s）。硬错误不重试。
// 主模型重试耗尽（限流或解析）→ 降级模型走同样的重试循环（此前降级是单发，坏一次即终局失败）。
// 表格双采样择优（2026-12-09 取证）：同一张课表两次识别方差极大（一次列对齐良好、一次标签
// 复读大面积丢内容），单次结果近乎掷硬币。表格类自动识别两次，按质量分取优。

// ---------- 识别前图像增强（2026-12-09 取证） ----------
// 手机暗色主题课表截图（约 750px 宽小字）两次采样均大面积丢课程、整行左移：
// 模型对小字低对比度内容读取失败。识别前统一做两步确定性增强：
// 1. 宽度不足 2000px 的小图 lanczos 放大（上限 3 倍，避免过度放大引入噪声）；
// 2. normalize() 直方图对比度拉伸——暗色主题下深底浅字的整体动态范围被拉开，小字更清晰。
// 3. 暗色图自动反色（2026-12-13 实测）：灰度化 + normalize + negate 把"深底浅字"转成
//    模型熟悉的"白底黑字"。同一张暗色课表 A/B 实验对比：仅放大+normalize 时周二/周三
//    课程整列左移；加灰度反色后 8 行课程全部读出且周三/四/五列位全部正确。
//    仅在灰度均值低于阈值（暗色主题）时启用，浅色截图不受影响。
// 增强失败（损坏图片等）时原样返回，不阻断识别。
const DARK_MEAN_THRESHOLD = 110; // 灰度均值低于此值视为暗色主题截图

async function enhanceImage(imageBase64: string): Promise<string> {
  try {
    const input = Buffer.from(imageBase64, 'base64');
    const meta = await sharp(input).metadata();
    if (!meta.width || !meta.height) return imageBase64;
    let img = sharp(input);
    if (meta.width < 2000) {
      const scale = Math.min(2000 / meta.width, 3);
      img = img.resize({ width: Math.round(meta.width * scale), kernel: 'lanczos3' });
    }
    const stats = await img.clone().grayscale().stats();
    const mean = stats.channels[0]?.mean ?? 128;
    if (mean < DARK_MEAN_THRESHOLD) {
      // 反色后追加轻度 sharpen 锐化（2026-12-13 取证）：教师名/教室号等小字在反色图里
      // 边缘仍偏软，模型偶发把 IA313 读成 1A313、姜鸿读成董荣昌。锐化只在此分支启用，
      // 浅色截图路径不变。
      img = img.grayscale().normalize().negate().sharpen();
    } else {
      img = img.normalize();
    }
    const out = await img.png().toBuffer();
    return out.toString('base64');
  } catch {
    return imageBase64;
  }
}

export async function analyzeScreenshot(
  imageBase64: string,
  mime: string,
): Promise<AnalyzeOutcome> {
  imageBase64 = await enhanceImage(imageBase64);
  let lastError: unknown;
  let first: AnalyzeOutcome | null = null;
  try {
    first = await analyzeWithRetries(imageBase64, mime);
  } catch (e) {
    lastError = e;
  }
  if (first && first.result.category === 'table') {
    try {
      const second = await analyzeWithRetries(imageBase64, mime);
      if (tableQualityScore(second.result) > tableQualityScore(first.result)) return second;
    } catch {
      // 第二次失败不影响首次结果
    }
    return first;
  }
  if (first) return first;

  const fallbackModel = process.env.VISION_FALLBACK_MODEL;
  if (!fallbackModel) throw lastError;
  // 降级兜底：默认模型限流耗尽或解析失败时改用备用模型（均为免费档），保证归档链路不中断。
  // 代价：备用模型（glm-4v-flash）max_tokens 上限 1024，超长表格可能截断（修复器兜底抢救已读部分）。
  return analyzeWithRetries(imageBase64, mime, fallbackModel);
}

async function analyzeWithRetries(
  imageBase64: string,
  mime: string,
  modelOverride?: string,
): Promise<AnalyzeOutcome> {
  const MAX_PARSE_RETRY = 2;   // JSON 解析失败最多尝试 2 次
  const MAX_RATE_RETRY = 3;    // 429 限流最多尝试 3 次
  let parseAttempts = 0;
  let rateAttempts = 0;
  let lastError: unknown;
  while (parseAttempts < MAX_PARSE_RETRY && rateAttempts < MAX_RATE_RETRY) {
    try {
      return await analyzeScreenshotOnce(imageBase64, mime, modelOverride);
    } catch (e) {
      lastError = e;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('HTTP 429')) {
        rateAttempts++;
        if (rateAttempts >= MAX_RATE_RETRY) throw e;
        await new Promise((r) => setTimeout(r, rateAttempts * 5000)); // 5s → 10s
      } else if (msg.includes('无法解析为 JSON') || msg.includes('表格识别为空')) {
        parseAttempts++;
        if (parseAttempts >= MAX_PARSE_RETRY) throw e;
      } else {
        throw e; // 网络/鉴权等硬错误
      }
    }
  }
  throw lastError;
}

async function analyzeScreenshotOnce(
  imageBase64: string,
  mime: string,
  modelOverride?: string,
): Promise<AnalyzeOutcome> {
  const providerName = process.env.VISION_PROVIDER || 'ZHIPU';
  const provider = providers[providerName];
  if (!provider) throw new Error(`未知视觉模型厂商: ${providerName}`);
  const apiKey = process.env[provider.apiKeyEnv];
  if (!apiKey) throw new Error(`缺少 ${provider.apiKeyEnv} 环境变量`);
  const model = modelOverride || process.env.VISION_MODEL || 'glm-4v-flash';

  const started = Date.now();
  const res = await fetch(provider.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(provider.buildRequest(model, `data:${mime};base64,${imageBase64}`, ANALYZE_PROMPT)),
  });
  const latencyMs = Date.now() - started;
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`视觉模型调用失败 HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
  const body = await res.json();
  const raw: string = body?.choices?.[0]?.message?.content ?? '';

  const parsed = parseVisionJson(raw);
  // 数组归一化：偶发输出 [{...}] 而非单对象（实测 glm-4v-flash），取含 category 的元素
  const normalized = Array.isArray(parsed)
    ? (parsed.find(
        (x): x is Record<string, unknown> =>
          !!x && typeof x === 'object' && 'category' in (x as object),
      ) ?? null)
    : parsed;
  if (!normalized || typeof normalized !== 'object') {
    // 观测点：带原始输出片段，便于定位模型输出缺陷
    throw new Error(
      `视觉模型输出无法解析为 JSON（模型 ${model}），原始输出片段：${raw.slice(0, 400)}`,
    );
  }
  const p = normalized as Record<string, unknown>;

  const category = ['table', 'chat', 'notice', 'other'].includes(String(p.category))
    ? (p.category as ScreenshotCategory)
    : 'other';
  const extractedText =
    typeof p.extracted_text === 'string'
      ? p.extracted_text
      : JSON.stringify(p.extracted_text ?? '', null, 2);

  // 摘要兜底：模型偶发漏掉 summary（线上空白卡取证），从识别文本取前 30 字补位
  let summary =
    typeof p.summary === 'string' && p.summary.trim()
      ? p.summary.trim()
      : extractedText.replace(/\s+/g, ' ').trim().slice(0, 30);
  // 页面自反截图提示（2026-12-03 取证）：用户会把截库详情页再截图上传，此时课表等正文
  // 只是页面里的缩略图，识别精度骤降。识别文本含 ≥3 个应用 UI 标记时在摘要前缀提醒。
  const UI_MARKERS = ['返回截库', '一键转换', '识别内容', '归档于', '库库划重点', '结构化数据', '拍立得'];
  if (UI_MARKERS.filter((m) => extractedText.includes(m)).length >= 3) {
    summary = `⚠️疑似截库页面截图 ${summary}`;
  }

  // structured 形态归一化（2026-12-01 线上取证）：
  // ① 部分模型把 rows 直接放顶层而非 structured 内；② 偶发多套一层壳 structured: { table: { rows } }；
  // ③ table 直接输出二维数组。统一归位到 structured.rows，再走行宽归一化（矩形化+去空行）。
  const rawStructured =
    (p.structured as Record<string, unknown> | undefined) ??
    ({ } as Record<string, unknown>);
  const normalizedStructured: Record<string, unknown> = { ...rawStructured };
  if (!Array.isArray(normalizedStructured.rows)) {
    const nestedTable = normalizedStructured.table as unknown;
    if (Array.isArray(nestedTable) && nestedTable.some((r) => Array.isArray(r))) {
      normalizedStructured.rows = nestedTable; // table 直接是二维数组
    } else if (nestedTable && typeof nestedTable === 'object' && Array.isArray((nestedTable as Record<string, unknown>).rows)) {
      normalizedStructured.rows = (nestedTable as Record<string, unknown>).rows; // { table: { rows } }
    } else if (Array.isArray(p.rows)) {
      normalizedStructured.rows = p.rows; // 顶层 rows
    }
  }
  if (category === 'table') {
    // 坐标式优先（cells 带 r/c，结构性防左移），失败再走 rows 二维数组兜底
    const fromCells = buildTableRowsFromCells(normalizedStructured, p);
    if (fromCells) {
      delete normalizedStructured.headers;
      delete normalizedStructured.row_labels;
      delete normalizedStructured.cells;
      normalizedStructured.rows = fromCells;
    } else if (Array.isArray(normalizedStructured.rows) && (normalizedStructured.rows as unknown[]).some((r) => Array.isArray(r))) {
      normalizedStructured.rows = normalizeTableRows(normalizedStructured.rows as unknown[]);
    } else {
      // 表格行为空属可重试失败（同一张图重试常能读出），交由 analyzeWithRetries 处理
      throw new Error('表格识别为空（rows 缺失）');
    }
  }
  const structured = normalizedStructured as object;

  return {
    result: {
      category,
      summary,
      extractedText,
      structured,
    },
    raw,
    latencyMs,
    usage: (body.usage as VisionUsage) ?? null,
  };
}
