import { Controller, Get, Inject, Param } from '@nestjs/common';
import { FinanceService } from './finance.service.js';
import { renderPrice, renderHistory } from './format.js';
import { TextRoute } from './text-route.js';

// ทุกเส้นทางด้านล่างขึ้นต้นด้วย /api
@Controller('api')
export class FinanceController {
  constructor(
    @Inject(FinanceService) private readonly service: FinanceService,
  ) {}

  @Get('health')
  health() {
    return { status: 'ok' };
  }

  @TextRoute('btc')
  async btc() {
    const data = await this.service.getPrice('BTC-USD');
    return renderPrice('BTC', data);
  }

  @TextRoute('gold/spot')
  async spot() {
    const data = await this.service.getPrice('XAUUSD');
    return renderPrice('ทองคำ Spot (XAUUSD)', data);
  }

  @TextRoute(['gold', 'gold/futures'])
  async futures() {
    const data = await this.service.getPrice('GC=F');
    return renderPrice('ทองคำ Futures (GC=F)', data);
  }

  @TextRoute('nvda')
  async nvda() {
    const data = await this.service.getPrice('NVDA');
    return renderPrice('NVDA', data);
  }

  // เช่น /api/stock/NVDA จะได้ symbol เป็น NVDA
  @TextRoute('stock/:symbol')
  async stock(@Param('symbol') symbol: string) {
    const data = await this.service.getPrice(symbol);
    return renderPrice(symbol.toUpperCase(), data);
  }

  @TextRoute('history/:symbol')
  async history(@Param('symbol') symbol: string) {
    const data = await this.service.history(symbol);
    return renderHistory(data);
  }
}
