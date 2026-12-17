import { ServiceUnavailableException } from '@nestjs/common';

// เก็บข้อมูลชั่วคราวเพื่อลดจำนวนครั้งที่เรียกเว็บภายนอก
const cache = new Map<string, { expires: number; value: unknown }>();
const pending = new Map<string, Promise<unknown>>();

export async function cached<T>(
  key: string,
  seconds: number,
  load: () => Promise<T>,
): Promise<T> {
  const saved = cache.get(key);
  if (saved && saved.expires > Date.now()) return saved.value as T;

  // ถ้ามีคนขอราคาเดียวกันอยู่แล้ว ให้รอผลจากคำขอแรก
  const running = pending.get(key);
  if (running) return running as Promise<T>;
  if (pending.size >= 20)
    throw new ServiceUnavailableException('Too many upstream requests');

  const request = load().catch(() => {
    throw new ServiceUnavailableException('Market data unavailable');
  });
  pending.set(key, request);
  try {
    const value = await request;
    if (cache.size >= 500) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { value, expires: Date.now() + seconds * 1000 });
    return value;
  } finally {
    pending.delete(key);
  }
}
