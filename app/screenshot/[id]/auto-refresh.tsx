'use client';
// 详情页识别中自动刷新：pending 态每 3s 调 router.refresh() 重读服务端数据，终态后停止
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [router]);
  return (
    <p className="mt-3 text-sm text-violet-600 flex items-center gap-2">
      <span className="inline-block h-3 w-3 rounded-full border-2 border-violet-500 border-t-transparent animate-spin" />
      AI 正在识别这张截图，通常 10–30 秒，完成后本页自动更新
    </p>
  );
}
