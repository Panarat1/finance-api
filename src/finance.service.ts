import { Injectable, BadRequestException } from '@nestjs/common';
import { cached } from './cache.js';

const requestHeaders = {
  Accept: 'application/json',
  'User-Agent': 'FinanceAPI/1.0 (https://finance-api-5tw6.onrender.com/docs)',
};

// รูปแบบข้อมูลที่ใช้จาก Yahoo Finance
type ChartMeta = {
  regularMarketPrice?: number;
  currency?: string;
  regularMarketTime?: number;
};
type ChartResult = {
  meta: ChartMeta;
  timestamp?: number[];
  indicators?: {
    quote?: Array<{
      close?: Array<number | null>;
    }>;
  };
};

@Injectable()
export class FinanceService {
  // เลือกแหล่งข้อมูลตามชื่อสินทรัพย์
  async getPrice(raw: string) {
    const symbol = this.validate(raw);
    if (symbol === 'XAUUSD') return this.market('XAU');
    if (symbol === 'NVDA') return this.nvda();
    if (symbol === 'BTC-USD') {
      try {
        return await this.quote(symbol);
      } catch {
        return this.market('BTC');
      }
    }
    return this.quote(symbol);
  }
  // เมื่อ Yahoo จำกัดคำขอ ให้พัก 1 นาทีก่อนลองอีกครั้ง
  private retryAfter = 0;
  private async chart(
    symbol: string,
    range: string,
    interval: string,
  ): Promise<ChartResult> {
    if (Date.now() < this.retryAfter) throw new Error('Yahoo request cooldown');
    const url = new URL(
      'https://query1.finance.yahoo.com/v8/finance/chart/' +
        encodeURIComponent(symbol),
    );
    url.searchParams.set('range', range);
    url.searchParams.set('interval', interval);
    const response = await fetch(url, {
      headers: requestHeaders,
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      console.warn('Yahoo chart HTTP', response.status);
      if (response.status === 429) this.retryAfter = Date.now() + 60000;
      throw new Error('Yahoo HTTP ' + response.status);
    }
    const json = (await response.json()) as {
      chart?: { result?: ChartResult[] };
    };
    const result = json.chart?.result?.[0];
    if (!result?.meta) throw new Error('Yahoo returned no market data');
    return result;
  }
  private validate(symbol: string) {
    if (!/^[A-Z0-9.^=\-]{1,24}$/i.test(symbol))
      throw new BadRequestException('Invalid symbol');
    if (/^(?:ETH|ETHEREUM)(?:$|-|USD|BTC|EUR|THB)/i.test(symbol))
      throw new BadRequestException('Unsupported symbol');
    return symbol.toUpperCase();
  }
  // ใช้ Gold API สำหรับทอง Spot และเป็นแหล่งสำรองของ Bitcoin
  private market(asset: 'XAU' | 'BTC') {
    return cached('market:' + asset, 30, async () => {
      const response = await fetch('https://api.gold-api.com/price/' + asset, {
        signal: AbortSignal.timeout(18000),
        headers: requestHeaders,
      });
      if (!response.ok) throw new Error('Gold API HTTP ' + response.status);
      const dataRow = (await response.json()) as {
        price: number;
        symbol: string;
        updatedAt: string;
        currency?: string;
      };
      if (
        dataRow.symbol !== asset ||
        (dataRow.currency && dataRow.currency !== 'USD') ||
        !Number.isFinite(dataRow.price) ||
        dataRow.price <= 0 ||
        !Number.isFinite(Date.parse(dataRow.updatedAt))
      )
        throw new Error('Unexpected price data');
      return {
        price: dataRow.price,
        currency: 'USD',
        updatedAt: dataRow.updatedAt,
      };
    });
  }
  // เลือกรายการซื้อขายล่าสุดจากทั้งในและนอกเวลาตลาด
  private nvda() {
    return cached('nvda:latest', 30, async () => {
      const res = await fetch(
        'https://api.robinhood.com/marketdata/quotes/NVDA/',
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(12000),
        },
      );
      if (!res.ok) throw new Error('NVDA quote unavailable');
      const dataRow = (await res.json()) as Record<string, string>;
      if (dataRow.symbol !== 'NVDA') throw new Error('Unexpected instrument');
      const trades = [
        {
          price: Number(dataRow.last_trade_price),
          time: Date.parse(dataRow.venue_last_trade_time),
        },
        {
          price: Number(dataRow.last_non_reg_trade_price),
          time: Date.parse(dataRow.venue_last_non_reg_trade_time),
        },
      ].filter(
        (t) =>
          Number.isFinite(t.price) && t.price > 0 && Number.isFinite(t.time),
      );
      const last = trades.sort((a, b) => b.time - a.time)[0];
      if (!last) throw new Error('Missing trade');
      return {
        price: last.price,
        currency: 'USD',
        updatedAt: new Date(last.time).toISOString(),
      };
    }).catch(() => this.quote('NVDA'));
  }
  private quote(symbol: string) {
    return cached('q:' + symbol, 30, async () => {
      const chart = await this.chart(symbol, '1d', '5m');
      const dataRow = chart.meta;
      const price = dataRow.regularMarketPrice ?? null;
      if (price === null) throw new Error('Yahoo returned no quote');
      return {
        price,
        currency: dataRow.currency ?? null,
        updatedAt: dataRow.regularMarketTime
          ? new Date(dataRow.regularMarketTime * 1000).toISOString()
          : null,
      };
    });
  }
  history(raw: string) {
    const symbol = this.validate(raw);
    // BTC แสดงเฉพาะราคาปัจจุบัน
    if (/^BTC(?:$|-|USD|THB)/.test(symbol)) {
      throw new BadRequestException('BTC history is disabled');
    }

    return cached('h:' + symbol, 300, async () => {
      const data = await this.chart(symbol, '1mo', '1d');
      const dataRow = data.indicators?.quote?.[0];
      const quotes = (data.timestamp ?? []).map((t, i) => ({
        date: new Date(t * 1000).toISOString(),
        close: dataRow?.close?.[i] ?? null,
      }));
      return { symbol, quotes };
    });
  }
}
