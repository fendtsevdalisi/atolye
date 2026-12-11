import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Öğretme kipinin kayıtlarını proje içindeki kayitlar/ klasörüne yazar.
 * Yalnız yerel geliştirme sunucusunda çalışır; dosya adı sunucuda üretilir.
 */
function recordingsPlugin(): Plugin {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'kayitlar');
  const MAX_BYTES = 200 * 1024 * 1024;
  return {
    name: 'atolye-kayitlar',
    configureServer(server) {
      // Kamera videosu: saniyelik parçalar sırayla dosyanın sonuna eklenir.
      server.middlewares.use('/api/video', (req, res) => {
        const q = new URL(req.url ?? '', 'http://x').searchParams;
        const name = q.get('ad') ?? '';
        const ext = q.get('tur') ?? '';
        if (req.method !== 'POST' || !/^[0-9T-]{1,40}$/.test(name) || !/^(mp4|webm)$/.test(ext)) {
          res.statusCode = 400;
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_BYTES) req.destroy();
          else chunks.push(c);
        });
        req.on('end', async () => {
          try {
            await mkdir(dir, { recursive: true });
            await appendFile(path.join(dir, `video-${name}.${ext}`), Buffer.concat(chunks));
            res.end();
          } catch (err) {
            res.statusCode = 500;
            res.end(String(err));
          }
        });
      });
      server.middlewares.use('/api/kayit', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_BYTES) req.destroy();
          else chunks.push(c);
        });
        req.on('end', async () => {
          try {
            const body = Buffer.concat(chunks).toString('utf8');
            JSON.parse(body); // geçerli mi
            await mkdir(dir, { recursive: true });
            const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            const file = `ogretme-${stamp}.json`;
            await writeFile(path.join(dir, file), body, 'utf8');
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ file: `kayitlar/${file}` }));
          } catch (err) {
            res.statusCode = 400;
            res.end(String(err));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [recordingsPlugin()],
  server: { port: 5180, strictPort: true, open: false, watch: { ignored: ['**/kayitlar/**'] } },
  // Yerel uygulama: three.js + MediaPipe tek paket, boyut uyarısı gereksiz.
  build: { chunkSizeWarningLimit: 2000 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
