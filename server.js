import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

const app = express();

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/weight/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/', (_req, res) => {
  res.redirect(302, '/weight/');
});

app.use('/weight', express.static(distDir, { index: 'index.html' }));

app.use('/weight', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`Weight app listening at http://localhost:${port}/weight/`);
});
