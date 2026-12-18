import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { FinanceController } from './finance.controller.js';
import { FinanceService } from './finance.service.js';

// รวมส่วนรับคำขอและส่วนดึงข้อมูลไว้ในแอปเดียวกัน
@Module({ controllers: [FinanceController], providers: [FinanceService] })
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const origins = process.env.CORS_ORIGIN?.split(',') ?? '*';
  app.enableCors({ origin: origins, methods: ['GET'] });

  // เปิด /docs เพื่อทดลองเรียก API ในเบราว์เซอร์
  const config = new DocumentBuilder()
    .setTitle('Finance API')
    .setVersion('4.0.4')
    .build();
  const docs = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, docs);

  // Render กำหนด PORT ให้ ส่วนเครื่องตัวเองใช้ 3000
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
}
bootstrap();
