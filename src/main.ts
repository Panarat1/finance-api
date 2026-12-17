import 'reflect-metadata';
import { Module, Controller, Get, Param, Injectable, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import YahooFinance from 'yahoo-finance2';
@Injectable()
class FinanceService {
  private yahoo = new YahooFinance();
  private cache = new Map<string,{expires:number,value:unknown}>();
  private pending = new Map<string,Promise<unknown>>();
  private validate(symbol:string) { if (!/^[A-Z0-9.^=\-]{1,24}$/i.test(symbol)) throw new BadRequestException('Invalid symbol'); return symbol.toUpperCase(); }
  private async cached(key:string, ttl:number, load:()=>Promise<unknown>) {
    const hit=this.cache.get(key); if(hit && hit.expires>Date.now()) return hit.value;
    const running=this.pending.get(key); if(running) return running;
    if(this.pending.size>=20) throw new ServiceUnavailableException('Too many upstream requests');
    const task=(async()=>{try { const value=await load(); if(this.cache.size>=500) this.cache.delete(this.cache.keys().next().value!); this.cache.set(key,{expires:Date.now()+ttl,value}); return value; } catch { throw new ServiceUnavailableException('Yahoo Finance data unavailable'); } finally { this.pending.delete(key); }})();
    this.pending.set(key,task); return task;
  }
  quote(raw:string) { const symbol=this.validate(raw); return this.cached('q:'+symbol,30000,async()=>{const q=await this.yahoo.quote(symbol); return {symbol:q.symbol,price:q.regularMarketPrice??null,currency:q.currency??null,change:q.regularMarketChange??null,changePercent:q.regularMarketChangePercent??null,high:q.regularMarketDayHigh??null,low:q.regularMarketDayLow??null,updatedAt:q.regularMarketTime??null,source:'Yahoo Finance',instrument:symbol==='GC=F'?'Gold Futures':undefined};}); }
  history(raw:string) {const symbol=this.validate(raw);return this.cached('h:'+symbol,300000,async()=>{const data=await this.yahoo.chart(symbol,{period1:new Date(Date.now()-30*86400000),interval:'1d'});return {symbol,interval:'1d',quotes:data.quotes};});}
}
@Controller('api')
class FinanceController {
 constructor(private readonly service:FinanceService){}
 @Get('gold') gold(){return this.service.quote('GC=F');}
 @Get('btc') btc(){return this.service.quote('BTC-USD');}
 @Get('eth') eth(){return this.service.quote('ETH-USD');}
 @Get('stock/:symbol') stock(@Param('symbol') symbol:string){return this.service.quote(symbol);}
 @Get('history/:symbol') history(@Param('symbol') symbol:string){return this.service.history(symbol);}
 @Get('health') health(){return {status:'ok'};}
}
@Module({controllers:[FinanceController],providers:[FinanceService]}) class AppModule{}
async function bootstrap(){const app=await NestFactory.create(AppModule);app.enableCors({origin:process.env.CORS_ORIGIN?.split(',')??'*',methods:['GET']});SwaggerModule.setup('docs',app,SwaggerModule.createDocument(app,new DocumentBuilder().setTitle('Finance API').setVersion('1.0').build()));await app.listen(Number(process.env.PORT??3000),'0.0.0.0');} bootstrap();
