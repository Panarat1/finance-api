# Finance API · Bruno

เปิด Bruno แล้วเลือก Open Collection จากนั้นเลือกโฟลเดอร์ bruno ที่มี bruno.json อยู่ด้านใน

1. เลือก Environment ชื่อ Render เพื่อทดสอบเซิร์ฟเวอร์จริง หรือ Local สำหรับ http://localhost:3000
2. เลือก Health แล้วกด Send เพื่อตรวจว่าเซิร์ฟเวอร์พร้อม
3. เลือกคำขอที่ลงท้ายด้วย Thai เพื่อดูข้อความภาษาไทย หรือ JSON เพื่อดูข้อมูลสำหรับแอป
4. เปลี่ยนตัวแปร symbol ใน Environment ที่ใช้งานเพื่อทดสอบหุ้นอื่นด้วย Stock ค่าเริ่มต้นคือ NVDA
5. เปิด Collection Runner เพื่อทดสอบทั้งชุด

Gold Spot คือ XAUUSD ส่วน Gold Futures ไม่ได้รวมในชุดนี้เพราะ Yahoo เคยจำกัดคำขอจาก Render หุ้นอื่นที่อาศัย Yahoo อาจตอบ 503 ได้ เมื่อ Render พักการทำงาน คำขอแรกอาจช้า ให้ลอง Health อีกครั้งหลังเซิร์ฟเวอร์ตื่น

## รันจาก Terminal

ใช้ Bruno CLI 4.4.0 จากโฟลเดอร์ bruno

```sh
npx --yes @usebruno/cli@4.4.0 run --env Render
```

สำหรับ Local ให้รัน npm ci, npm run build และ npm start จากโฟลเดอร์หลักของโปรเจกต์ จากนั้นเปิดอีก Terminal ในโฟลเดอร์ bruno แล้วรัน

```sh
npx --yes @usebruno/cli@4.4.0 run --env Local
```

การทดสอบตรวจ HTTP 200 และรูปแบบข้อมูล ไม่ตรวจว่าราคาตรงกับโบรกเกอร์หรือเป็นข้อมูลเรียลไทม์
