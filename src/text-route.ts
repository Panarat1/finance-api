import {
  applyDecorators,
  Catch,
  HttpException,
  ArgumentsHost,
  UseFilters,
  Get,
  Header,
} from '@nestjs/common';
// ใช้กับ URL ที่แสดงข้อความไทยเท่านั้น ส่วน /json ใช้รูปแบบปกติของ NestJS
@Catch(HttpException)
class TextError {
  catch(err: HttpException, host: ArgumentsHost) {
    const status = err.getStatus();
    host
      .switchToHttp()
      .getResponse()
      .status(status)
      .type('text/plain')
      .send(status === 400 ? 'สัญลักษณ์ไม่ถูกต้อง' : 'ยังดึงราคาไม่ได้ กรุณาลองใหม่ภายหลัง');
  }
}
export function TextRoute(path: string | string[]) {
  return applyDecorators(
    Get(path),
    UseFilters(TextError),
    Header('Content-Type', 'text/plain; charset=utf-8'),
    Header('Cache-Control', 'no-store'),
  );
}
