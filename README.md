# Finance API
Node.js 22+, NestJS and native fetch. Run `npm ci`, `npm run build`, `npm start`. For development use `npm run start:dev`. Swagger: http://localhost:3000/docs.

Render Web Service uses the main branch. Build with `npm ci --include=dev && npm run build`, start with `npm start`, and set the health check to `/api/health` in the dashboard. Verify /api/health, /api/btc, /api/nvda and /api/gold/spot on the assigned HTTPS domain. Free hosting may sleep or change terms. Yahoo Finance is unofficial and may throttle or delay data; GC=F is futures, not spot XAUUSD. Check data licensing before public redistribution. CORS_ORIGIN optionally restricts allowed browser origins. Add authentication/rate limiting before high-traffic public use.
