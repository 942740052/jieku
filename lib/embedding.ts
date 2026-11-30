// F6 · 向量化抽象层（V0.3 决议：默认 SiliconFlow bge-m3，免费、1024 维）
// 设计约束：
// 1. 向量维度必须与 screenshots.embedding 列一致（1024），调用后显式校验
// 2. 换 Embedding 模型需重建索引与回填（V0.2 已知约束），此处统一出口便于切换
// 3. 厂商经 EMBED_PROVIDER 环境变量切换，业务零感知

interface EmbedProviderImpl {
  endpoint: string;
  apiKeyEnv: string;
  buildRequest: (model: string, input: string) => object;
  pickEmbedding: (body: unknown) => number[];
}

const providers: Record<string, EmbedProviderImpl> = {
  SILICONFLOW: {
    endpoint: 'https://api.siliconflow.cn/v1/embeddings',
    apiKeyEnv: 'SILICONFLOW_API_KEY',
    buildRequest(model, input) {
      return { model, input, encoding_format: 'float' };
    },
    pickEmbedding(body) {
      return (body as { data?: { embedding?: number[] }[] })?.data?.[0]?.embedding ?? [];
    },
  },
  ZHIPU: {
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/embeddings',
    apiKeyEnv: 'ZHIPU_API_KEY',
    buildRequest(model, input) {
      // 智谱 embedding-3 支持指定维度；bge-m3 为固定 1024 维
      return { model, input, dimensions: 1024 };
    },
    pickEmbedding(body) {
      return (body as { data?: { embedding?: number[] }[] })?.data?.[0]?.embedding ?? [];
    },
  },
};

const EXPECTED_DIMENSIONS = 1024;

const DEFAULT_MODEL: Record<string, string> = {
  SILICONFLOW: 'BAAI/bge-m3',
  ZHIPU: 'embedding-3',
};

export async function embedText(text: string): Promise<number[]> {
  const providerName = process.env.EMBED_PROVIDER || 'SILICONFLOW';
  const provider = providers[providerName];
  if (!provider) throw new Error(`未知向量厂商: ${providerName}`);
  const apiKey = process.env[provider.apiKeyEnv];
  if (!apiKey) throw new Error(`缺少 ${provider.apiKeyEnv} 环境变量`);

  // 输入截断：取「摘要 + 全文」前段足够表达语义，避免超长输入
  const input = text.slice(0, 4000);
  const model = process.env.EMBED_MODEL || DEFAULT_MODEL[providerName];

  const res = await fetch(provider.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(provider.buildRequest(model, input)),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Embedding 调用失败 HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
  const body = await res.json();
  const embedding = provider.pickEmbedding(body);
  if (!Array.isArray(embedding) || embedding.length !== EXPECTED_DIMENSIONS) {
    throw new Error(
      `Embedding 返回维度异常：期望 ${EXPECTED_DIMENSIONS}，实际 ${embedding?.length ?? '未知'}`,
    );
  }
  return embedding;
}

// 归档向量化的文本口径：摘要 + 识别全文，保证"找内容"与"找主题"都命中
export function buildEmbeddingInput(summary: string, extractedText: string): string {
  return `${summary}\n${extractedText}`.slice(0, 4000);
}
