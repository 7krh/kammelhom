import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

const PACKS = path.resolve(__dirname, '../tools/audio/packs');
const OUT = path.resolve(__dirname, 'public/assets/audio');
const NAME = /^[a-z]+(-[a-z]+)*\d*$/;

/** Dev server only: gives the sound lab its source recordings and lets this computer save choices into the game. */
export function soundLab(): Plugin {
  return {
    name: 'kammelhom-sound-lab',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/lab-audio', (req, res) => {
        const url = (req.url ?? '').split('?')[0];
        const end = (code: number, body: string | Buffer) => { res.statusCode = code; res.end(body); };
        const pack = url.match(/^\/pack\/(casino|ui|real)\/([\w-]+)$/);
        if (req.method === 'GET' && pack) {
          const file = ['ogg', 'wav'].map((ext) => path.join(PACKS, pack[1], `${pack[2]}.${ext}`)).find((f) => fs.existsSync(f));
          return file ? end(200, fs.readFileSync(file)) : end(404, 'missing');
        }
        const name = url.match(/^\/save\/([\w-]+)$/)?.[1];
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
        const sameOrigin = req.headers.origin === `http://${req.headers.host}`;
        if (req.method === 'POST' && name && NAME.test(name) && local && sameOrigin) {
          const parts: Buffer[] = [];
          let size = 0;
          req.on('data', (d: Buffer) => { size += d.length; if (size > 2e6) req.destroy(); else parts.push(d); });
          req.on('end', () => {
            const body = Buffer.concat(parts);
            if (body.toString('latin1', 0, 4) !== 'RIFF') return end(400, 'not a wav');
            fs.writeFileSync(path.join(OUT, `${name}.wav`), body);
            end(200, 'ok');
          });
          return;
        }
        end(404, 'not found');
      });
    },
  };
}
