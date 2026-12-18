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
  // เก็บราคาสุดท้าย 30 วินาที รวมถึงราคาจากแหล่งสำรอง
  getPrice(raw: string) {
    const symbol = this.validate(raw);
    return cached('price:' + symbol, 30, () => this.loadPrice(symbol));
  }

  private async loadPrice(symbol: string) {
    if (symbol === 'NVDA') {
      try {
        return await this.nvda();
      } catch {
        return this.quote(symbol);
      }
    }
    try {
      return await this.quote(symbol);
    } catch (error) {
      if (symbol === 'GC=F') return this.goldFutures();
      if (symbol === 'BTC-USD') return this.bitcoin();
      throw error;
    }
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

  // ใช้สัญญาทองคำ COMEX จาก CNBC เมื่อ Yahoo ดึงราคาไม่ได้
  private async goldFutures() {
    const url = 'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol' +
      '?symbols=@GC.1&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=0&output=json';
    const response = await fetch(url, {
      headers: requestHeaders,
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error('CNBC HTTP ' + response.status);
    const data = await response.json();
    const quote = data?.FormattedQuoteResult?.FormattedQuote?.[0];
    if (quote?.symbol !== '@GC.1' || quote.subType !== 'Future' ||
        quote.currencyCode !== 'USD' || !quote.last_time)
      throw new Error('Unexpected gold contract');
    const price = Number(String(quote.last).replaceAll(',', ''));
    const updatedAt = new Date(quote.last_time);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(updatedAt.getTime()))
      throw new Error('Invalid futures quote');
    return { price, currency: 'USD', updatedAt, name: 'Gold Futures (CNBC @GC.1)' };
  }

  private async bitcoin() {
    const response = await fetch('https://api.gold-api.com/price/BTC', {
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
      dataRow.symbol !== 'BTC' ||
      (dataRow.currency && dataRow.currency !== 'USD') ||
      !Number.isFinite(dataRow.price) ||
      dataRow.price <= 0 ||
      !Number.isFinite(Date.parse(dataRow.updatedAt))
    )
      throw new Error('Unexpected price data');
    return {
      price: dataRow.price,
      currency: 'USD',
      updatedAt: new Date(dataRow.updatedAt),
    };
  }

  // เลือกรายการซื้อขายล่าสุดจากทั้งในและนอกเวลาตลาด
  private async nvda() {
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
      (t) => Number.isFinite(t.price) && t.price > 0 && Number.isFinite(t.time),
    );
    const last = trades.sort((a, b) => b.time - a.time)[0];
    if (!last) throw new Error('Missing trade');
    return {
      price: last.price,
      currency: 'USD',
      updatedAt: new Date(last.time),
    };
  }

  private async quote(symbol: string) {
    const { meta: dataRow } = await this.chart(symbol, '1d', '5m');
    const price = dataRow.regularMarketPrice ?? null;
    if (price === null) throw new Error('Yahoo returned no quote');
    return {
      price,
      currency: dataRow.currency ?? null,
      updatedAt: dataRow.regularMarketTime
        ? new Date(dataRow.regularMarketTime * 1000)
        : null,
    };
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
        date: new Date(t * 1000),
        close: dataRow?.close?.[i] ?? null,
      }));
      return { symbol, quotes };
    });
  }
}
