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

  private async showPrice(symbol: string, name = symbol) {
    const data = await this.service.getPrice(symbol);
    return renderPrice(name, data);
  }

  @TextRoute('btc')
  btc() {
    return this.showPrice('BTC-USD', 'BTC');
  }

  @TextRoute('gold/spot')
  spot() {
    return this.showPrice('XAUUSD', 'ทองคำ Spot (XAUUSD)');
  }

  @TextRoute(['gold', 'gold/futures'])
  futures() {
    return this.showPrice('GC=F', 'ทองคำ Futures (GC=F)');
  }

  @TextRoute('nvda')
  nvda() {
    return this.showPrice('NVDA');
  }

  // เช่น /api/stock/NVDA จะได้ symbol เป็น NVDA
  @TextRoute('stock/:symbol')
  stock(@Param('symbol') symbol: string) {
    return this.showPrice(symbol.toUpperCase());
  }

  @TextRoute('history/:symbol')
  async history(@Param('symbol') symbol: string) {
    const data = await this.service.history(symbol);
    return renderHistory(data);
  }
}
