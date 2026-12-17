import 'reflect-metadata';
import { Module, Controller, Get, Header, Param, Injectable, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ApiOperation, SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
type ChartMeta = {symbol:string;regularMarketPrice?:number;currency?:string;regularMarketDayHigh?:number;regularMarketDayLow?:number;regularMarketTime?:number;chartPreviousClose?:number;previousClose?:number};
type ChartResult = {meta:ChartMeta;timestamp?:number[];indicators?:{quote?:Array<{open?:Array<number|null>;high?:Array<number|null>;low?:Array<number|null>;close?:Array<number|null>;volume?:Array<number|null>}>}};

@Injectable()
class FinanceService {
  private retryAfter = 0;
  private async chart(symbol:string, range:string, interval:string):Promise<ChartResult> {
    if (Date.now()<this.retryAfter) throw new Error('Yahoo request cooldown');
    const url = new URL('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol));
    url.searchParams.set('range',range);
    url.searchParams.set('interval',interval);
    const response = await fetch(url,{headers:{Accept:'application/json','User-Agent':'FinanceAPI/1.0 (https://finance-api-5tw6.onrender.com/docs)'},signal:AbortSignal.timeout(15000)});
    if(!response.ok) {
      console.warn('Yahoo chart HTTP', response.status);
      if(response.status===429) this.retryAfter=Date.now()+60000;
      throw new Error('Yahoo HTTP '+response.status);
    }
    const json=await response.json() as {chart?:{result?:ChartResult[]}};
    const result=json.chart?.result?.[0];
    if(!result?.meta) throw new Error('Yahoo returned no market data');
    return result;
  }
  private cache = new Map<string,{expires:number,value:unknown}>();
  private pending = new Map<string,Promise<unknown>>();
  private validate(symbol:string) { if (!/^[A-Z0-9.^=\-]{1,24}$/i.test(symbol)) throw new BadRequestException('Invalid symbol'); return symbol.toUpperCase(); }
  private async cached(key:string, ttl:number, load:()=>Promise<unknown>) {
    const hit=this.cache.get(key); if(hit && hit.expires>Date.now()) return hit.value;
    const running=this.pending.get(key); if(running) return running;
    if(this.pending.size>=20) throw new ServiceUnavailableException('Too many upstream requests');
    const task=(async()=>{try { const value=await load(); if(this.cache.size>=500) this.cache.delete(this.cache.keys().next().value!); this.cache.set(key,{expires:Date.now()+ttl,value}); return value; } catch { throw new ServiceUnavailableException('Market data unavailable'); } finally { this.pending.delete(key); }})();
    this.pending.set(key,task); return task;
  }
  async market(asset:'XAU'|'BTC'|'ETH') {
    const symbol=asset==='XAU'?'XAUUSD':asset+'-USD';
    return this.cached('market:'+symbol,30000,async()=>{
      const response=await fetch('https://api.gold-api.com/price/'+asset,{
        signal:AbortSignal.timeout(18000),headers:{Accept:'application/json','User-Agent':'FinanceAPI/1.0 (https://finance-api-5tw6.onrender.com/docs)'}
      });
      if(!response.ok) throw new Error('Gold API HTTP '+response.status);
      const q=await response.json() as {price:number;symbol:string;updatedAt:string;currency?:string};
      if(q.symbol!==asset || (q.currency && q.currency!=='USD') ||
         !Number.isFinite(q.price) || q.price<=0 || !Number.isFinite(Date.parse(q.updatedAt)))
        throw new Error('Unexpected price data');
      return {symbol,price:q.price,currency:'USD',change:null,changePercent:null,high:null,low:null,
        updatedAt:new Date(q.updatedAt).toISOString(),source:'Gold API (gold-api.com)',
        instrument:asset==='XAU'?'Gold Spot':asset==='BTC'?'Bitcoin':'Ethereum'};
    });
  }
  quote(raw:string) {
    const symbol=this.validate(raw);
    return this.cached('q:'+symbol,30000,async()=>{
      const {meta:q}=await this.chart(symbol,'1d','5m');
      const price=q.regularMarketPrice??null;
      if(price===null) throw new Error('Yahoo returned no quote');
      const previous=q.chartPreviousClose??q.previousClose;
      const change=typeof previous==='number' ? price-previous : null;
      return {symbol:q.symbol,price,currency:q.currency??null,change,changePercent:change!==null&&previous ? change/previous*100:null,high:q.regularMarketDayHigh??null,low:q.regularMarketDayLow??null,updatedAt:q.regularMarketTime?new Date(q.regularMarketTime*1000).toISOString():null,source:'Yahoo Finance',instrument:symbol==='GC=F'?'Gold Futures':undefined};
    });
  }
  history(raw:string) {
    const symbol=this.validate(raw);
    return this.cached('h:'+symbol,300000,async()=>{
      const data=await this.chart(symbol,'1mo','1d');
      const q=data.indicators?.quote?.[0];
      const quotes=(data.timestamp??[]).map((t,i)=>({date:new Date(t*1000).toISOString(),open:q?.open?.[i]??null,high:q?.high?.[i]??null,low:q?.low?.[i]??null,close:q?.close?.[i]??null,volume:q?.volume?.[i]??null}));
      return {symbol,interval:'1d',quotes};
    });
  }
}
@Controller('api')
class FinanceController {
 constructor(private readonly service:FinanceService){}
 @ApiOperation({summary:'Gold spot (XAUUSD), USD per troy ounce. Use /api/gold/futures for GC=F.'})
 @Get('gold/spot') spot(){return this.service.market('XAU');}
 @ApiOperation({summary:'Gold futures (GC=F) from Yahoo Finance'})
 @Get(['gold','gold/futures']) futures(){return this.service.quote('GC=F');}
 @Get('btc')
 @Header('Content-Type','text/plain; charset=utf-8')
 @Header('Cache-Control','no-store')
 @ApiOperation({summary:'BTC/USD in Thai with Bangkok quote time. For JSON use /api/btc/json.'})
 async btc(){
   const q=await this.btcJson() as {price:number;updatedAt:string|null};
   if(!Number.isFinite(q.price)) throw new ServiceUnavailableException('BTC price unavailable');
   const price=q.price.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
   const time=q.updatedAt && Number.isFinite(Date.parse(q.updatedAt))
     ? ' ตอน '+new Date(q.updatedAt).toLocaleTimeString('en-GB',{timeZone:'Asia/Bangkok',hour12:false})+' น. (เวลาไทย)'
     : ' (ไม่ระบุเวลาอัปเดต)';
   return 'BTC ตอนนี้ราคา '+price+' USD'+time;
 }
 @Get('btc/json') btcJson(){return this.service.quote('BTC-USD').catch(()=>this.service.market('BTC'));}
 @Get('eth') eth(){return this.service.quote('ETH-USD').catch(()=>this.service.market('ETH'));}
 @Get('stock/:symbol') stock(@Param('symbol') symbol:string){return this.service.quote(symbol);}
 @Get('history/:symbol') history(@Param('symbol') symbol:string){return this.service.history(symbol);}
 @Get('health') health(){return {status:'ok'};}
}
@Module({controllers:[FinanceController],providers:[FinanceService]}) class AppModule{}
async function bootstrap(){const app=await NestFactory.create(AppModule);app.enableCors({origin:process.env.CORS_ORIGIN?.split(',')??'*',methods:['GET']});SwaggerModule.setup('docs',app,SwaggerModule.createDocument(app,new DocumentBuilder().setTitle('Finance API').setDescription('/api/gold returns futures. /api/gold/spot returns XAUUSD. Gold API provides spot and backup crypto prices. Yahoo provides futures, stocks and history. Missing statistics are null.').setVersion('2.0').build()));await app.listen(Number(process.env.PORT??3000),'0.0.0.0');} bootstrap();
