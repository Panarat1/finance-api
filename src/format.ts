import { ServiceUnavailableException } from '@nestjs/common';
type Price = {
  name?: string;
  price: number;
  currency: string | null;
  updatedAt: Date | null;
};
type HistoryData = {
  symbol: string;
  quotes: Array<{ date: Date; close: number | null }>;
};
const bangkok = { timeZone: 'Asia/Bangkok' };
function money(n: number) {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
// ใช้เวลาของราคาที่ได้รับ ไม่ใช้เวลาที่ผู้ใช้เปิดหน้าเว็บ
export function renderPrice(name: string, quote: Price) {
  if (!Number.isFinite(quote.price)) throw new ServiceUnavailableException();
  const date = quote.updatedAt;
  let time = ' (ไม่ระบุเวลาอัปเดต)';
  let label = 'ตอนนี้ราคา';
  if (date && Number.isFinite(date.getTime())) {
    const day = date.toLocaleDateString('en-GB', bangkok);
    const today = day === new Date().toLocaleDateString('en-GB', bangkok);
    if (!today) label = 'ราคาล่าสุด';
    time =
      (today ? '' : ' วันที่ ' + day) +
      ' ตอน ' +
      date.toLocaleTimeString('en-GB', bangkok) +
      ' น. (เวลาไทย)';
  }
  if (name === 'NVDA' || name.startsWith('Gold Futures') || quote.name) {
    label = 'ราคาล่าสุด';
  }
  const currency = quote.currency ? ' ' + quote.currency : '';
  return `${quote.name ?? name} ${label} ${money(quote.price)}${currency}${time}`;
}

export function renderHistory(data: HistoryData) {
  const lines: string[] = [];
  // เริ่มจากวันล่าสุดและข้ามวันที่ไม่มีราคาปิด
  for (let i = data.quotes.length - 1; i >= 0; i--) {
    const item = data.quotes[i];
    if (item.close === null || !Number.isFinite(item.close)) continue;
    const day = item.date.toLocaleDateString('en-GB', bangkok);
    lines.push(`${day} ${data.symbol} ราคา ${money(item.close)}`);
  }
  if (lines.length === 0) throw new ServiceUnavailableException();
  return lines.join('\n');
}
