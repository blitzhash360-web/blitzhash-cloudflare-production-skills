// Express example. npm i express ; set TURNSTILE_SECRET_KEY in the server environment.
import express from 'express';
import { verifyTurnstile } from './siteverify.mjs';

const app = express();
app.use(express.urlencoded({ extended: false }));

app.post('/api/contact', async (req, res) => {
  const result = await verifyTurnstile({
    token: req.body['cf-turnstile-response'],
    secret: process.env.TURNSTILE_SECRET_KEY,
    remoteip: req.get('CF-Connecting-IP') || req.ip,
    expectedAction: 'contact',
  });
  if (!result.success) return res.status(403).json({ error: 'Verification failed', codes: result.errorCodes });
  res.json({ ok: true });
});

app.listen(3000);
