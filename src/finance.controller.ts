import { Controller, Get, Param } from '@nestjs/common';
import { FinanceService } from './finance.service.js';
import { renderPrice, renderHistory } from './format.js';
import { TextRoute } from './text-route.js';

// ทุกเส้นทางด้านล่างขึ้นต้นด้วย /api
@Controller('api')
export class FinanceController {
  constructor(private readonly service: FinanceService) {}

  @Get('health')
  health() {
    return { status: 'ok' };
  }

  // ตัวอย่าง /api/btc คืนข้อความไทย ส่วน /api/btc/json คืนข้อมูลดิบ

  @TextRoute('btc')
  async btc() {
    const data = await this.service.getPrice('BTC-USD');
    return renderPrice('BTC', data);
  }

  @Get('btc/json')
  btcJson() {
    return this.service.getPrice('BTC-USD');
  }

  @TextRoute('gold/spot')
  async spot() {
    const data = await this.service.getPrice('XAUUSD');
    return renderPrice('ทองคำ Spot (XAUUSD)', data);
  }

  @Get('gold/spot/json')
  spotJson() {
    return this.service.getPrice('XAUUSD');
  }

  @TextRoute(['gold', 'gold/futures'])
  async futures() {
    const data = await this.service.getPrice('GC=F');
    return renderPrice('ทองคำ Futures (GC=F)', data);
  }

  @Get(['gold/json', 'gold/futures/json'])
  futuresJson() {
    return this.service.getPrice('GC=F');
  }

  @TextRoute('nvda')
  async nvda() {
    const data = await this.service.getPrice('NVDA');
    return renderPrice('NVDA', data);
  }

  @Get('nvda/json')
  nvdaJson() {
    return this.service.getPrice('NVDA');
  }

  // เช่น /api/stock/NVDA จะได้ symbol เป็น NVDA
  @TextRoute('stock/:symbol')
  async stock(@Param('symbol') symbol: string) {
    const data = await this.service.getPrice(symbol);
    return renderPrice(symbol.toUpperCase(), data);
  }

  @Get('stock/:symbol/json')
  stockJson(@Param('symbol') symbol: string) {
    return this.service.getPrice(symbol);
  }

  @TextRoute('history/:symbol')
  async history(@Param('symbol') symbol: string) {
    const data = await this.service.history(symbol);
    return renderHistory(data);
  }

  @Get('history/:symbol/json')
  historyJson(@Param('symbol') symbol: string) {
    return this.service.history(symbol);
  }
}
