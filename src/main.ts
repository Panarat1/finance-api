import 'reflect-metadata';
import { applyDecorators, Catch, HttpException, ArgumentsHost, UseFilters, Module, Controller, Get, Header, Param, Injectable, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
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
  private validate(symbol:string) { if (!/^[A-Z0-9.^=\-]{1,24}$/i.test(symbol)) throw new BadRequestException('Invalid symbol'); if (/^(?:ETH|ETHEREUM)(?:$|-|USD|BTC|EUR|THB)/i.test(symbol)) throw new BadRequestException('Unsupported symbol'); return symbol.toUpperCase(); }
  private async cached(key:string, ttl:number, load:()=>Promise<unknown>) {
    const hit=this.cache.get(key); if(hit && hit.expires>Date.now()) return hit.value;
    const running=this.pending.get(key); if(running) return running;
    if(this.pending.size>=20) throw new ServiceUnavailableException('Too many upstream requests');
    const task=(async()=>{try { const value=await load(); if(this.cache.size>=500) this.cache.delete(this.cache.keys().next().value!); this.cache.set(key,{expires:Date.now()+ttl,value}); return value; } catch { throw new ServiceUnavailableException('Market data unavailable'); } finally { this.pending.delete(key); }})();
    this.pending.set(key,task); return task;
  }
  async market(asset:'XAU'|'BTC') {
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
        instrument:asset==='XAU'?'Gold Spot':'Bitcoin'};
    });
  }
  nvda() {
    return this.cached('nvda:latest',30000,async()=>{
      const res=await fetch('https://api.robinhood.com/marketdata/quotes/NVDA/',{
        headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)
      });
      if(!res.ok) throw new Error('NVDA quote unavailable');
      const q=await res.json() as Record<string,string>;
      if(q.symbol!=='NVDA') throw new Error('Unexpected instrument');
      const trades=[
        {price:Number(q.last_trade_price),time:Date.parse(q.venue_last_trade_time),session:'regular'},
        {price:Number(q.last_non_reg_trade_price),time:Date.parse(q.venue_last_non_reg_trade_time),session:'extended'}
      ].filter(t=>Number.isFinite(t.price)&&t.price>0&&Number.isFinite(t.time));
      const last=trades.sort((a,b)=>b.time-a.time)[0];
      if(!last) throw new Error('Missing trade');
      return {symbol:'NVDA',price:last.price,currency:'USD',session:last.session,
        updatedAt:new Date(last.time).toISOString(),source:'Robinhood',change:null,changePercent:null,high:null,low:null};
    }).catch(()=>this.quote('NVDA'));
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
      let data:ChartResult;
      try { data=await this.chart(symbol,'1mo','1d'); }
      catch (error) {
        if(symbol!=='BTC-USD') throw error;
        const res=await fetch('https://api.exchange.coinbase.com/products/'+symbol+'/candles?granularity=86400',{signal:AbortSignal.timeout(12000)});
        if(!res.ok) throw error;
        const bars=await res.json() as number[][];
        const quotes=bars.filter(b=>b.length>=6 && b.every(Number.isFinite) && (b[0]+86400)*1000<=Date.now())
          .sort((a,b)=>a[0]-b[0]).slice(-30).map(([t,low,high,open,close,volume])=>({date:new Date(t*1000).toISOString(),open,high,low,close,volume}));
        if(!quotes.length) throw error;
        return {symbol,interval:'1d',quotes,source:'Coinbase Exchange'};
      }
      const q=data.indicators?.quote?.[0];
      const quotes=(data.timestamp??[]).map((t,i)=>({date:new Date(t*1000).toISOString(),open:q?.open?.[i]??null,high:q?.high?.[i]??null,low:q?.low?.[i]??null,close:q?.close?.[i]??null,volume:q?.volume?.[i]??null}));
      return {symbol,interval:'1d',quotes};
    });
  }
}
type Price = { price:number; currency:string|null; updatedAt:string|null };
type HistoryData = {symbol:string;quotes:Array<{date:string;close:number|null}>};
const bangkok = {timeZone:'Asia/Bangkok'};
function money(n:number) {
  return n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}
function renderPrice(name:string, data:unknown) {
  const q=data as Price;
  if(!Number.isFinite(q.price)) throw new ServiceUnavailableException();
  const date=q.updatedAt ? new Date(q.updatedAt) : null;
  let time=' (ไม่ระบุเวลาอัปเดต)';
  let label='ตอนนี้ราคา';
  if(date && Number.isFinite(date.getTime())){
    const day=date.toLocaleDateString('en-GB',bangkok);
    const today=day===new Date().toLocaleDateString('en-GB',bangkok);
    if(!today) label='ราคาล่าสุด';
    time=(today?'':' วันที่ '+day)+' ตอน '+date.toLocaleTimeString('en-GB',bangkok)+' น. (เวลาไทย)';
  }
  if(name==='NVDA'){
    label='ราคาล่าสุด';
    if((data as {session?:string}).session==='extended') time+=' นอกเวลาตลาด';
  }
  return name+' '+label+' '+money(q.price)+(q.currency?' '+q.currency:'')+time;
}

@Catch(HttpException)
class TextError {
  catch(err:HttpException,host:ArgumentsHost){
    const status=err.getStatus();
    host.switchToHttp().getResponse().status(status).type('text/plain').send(
      status===400?'สัญลักษณ์ไม่ถูกต้อง':'ยังดึงราคาไม่ได้ กรุณาลองใหม่ภายหลัง');
  }
}
function TextRoute(path:string|string[]){
  return applyDecorators(Get(path),UseFilters(TextError),Header('Content-Type','text/plain; charset=utf-8'),Header('Cache-Control','no-store'));
}

@Controller('api')
class FinanceController {
 constructor(private readonly service:FinanceService){}
 @TextRoute('gold/spot') async spot(){return renderPrice('ทองคำ Spot (XAUUSD)',await this.spotJson());}
 @Get('gold/spot/json') spotJson(){return this.service.market('XAU');}

 @TextRoute(['gold','gold/futures']) async futures(){return renderPrice('ทองคำ Futures (GC=F)',await this.futuresJson());}
 @Get(['gold/json','gold/futures/json']) futuresJson(){return this.service.quote('GC=F');}

 @TextRoute('btc') async btc(){return renderPrice('BTC',await this.btcJson());}
 @Get('btc/json') btcJson(){return this.service.quote('BTC-USD').catch(()=>this.service.market('BTC'));}

 @TextRoute('nvda') async nvda(){return renderPrice('NVDA',await this.service.nvda());}
 @Get('nvda/json') nvdaJson(){return this.service.nvda();}
 @TextRoute('stock/:symbol') async stock(@Param('symbol') symbol:string){
   return renderPrice(symbol.toUpperCase(),await this.stockJson(symbol));
 }
 @Get('stock/:symbol/json') stockJson(@Param('symbol') symbol:string){
   switch(symbol.toUpperCase()){
     case 'NVDA':return this.service.nvda();
     case 'BTC-USD':return this.btcJson();
     case 'XAUUSD':return this.spotJson();
     default:return this.service.quote(symbol);
   }
 }

 @TextRoute('history/:symbol') async history(@Param('symbol') symbol:string){
   const data=await this.historyJson(symbol) as HistoryData;
   const lines=data.quotes.filter(q=>Number.isFinite(q.close)).reverse().map(q=>
     new Date(q.date).toLocaleDateString('en-GB',bangkok)+' '+data.symbol+' ราคา '+money(q.close!));
   if(!lines.length) throw new ServiceUnavailableException();
   return lines.join('\n');
 }
 @Get('history/:symbol/json') historyJson(@Param('symbol') symbol:string){return this.service.history(symbol);}
 @Get('health') health(){return {status:'ok'};}
}
@Module({controllers:[FinanceController],providers:[FinanceService]}) class AppModule{}
async function bootstrap(){const app=await NestFactory.create(AppModule);app.enableCors({origin:process.env.CORS_ORIGIN?.split(',')??'*',methods:['GET']});SwaggerModule.setup('docs',app,SwaggerModule.createDocument(app,new DocumentBuilder().setTitle('Finance API').setDescription('Price and history routes show Thai text. Append /json for structured data. /api/gold returns futures. /api/gold/spot returns XAUUSD. Gold API provides spot and backup BTC prices. NVDA includes extended hours via Robinhood with Yahoo regular-session fallback. Yahoo provides futures, stocks and history. Missing statistics are null.').setVersion('3.0').build()));await app.listen(Number(process.env.PORT??3000),'0.0.0.0');} bootstrap();
