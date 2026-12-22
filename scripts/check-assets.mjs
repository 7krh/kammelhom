import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_ASSETS = path.join(ROOT, 'client', 'public', 'assets');
const CLIENT_SRC = path.join(ROOT, 'client', 'src');

const MAX_SINGLE_ASSET_BYTES = 2 * 1024 * 1024; // 2 MB

const errors = [];

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

// 1. Max file size check in client/public/assets
const assetFiles = walkFiles(PUBLIC_ASSETS);
if (assetFiles.length === 0) {
  errors.push('client/public/assets is empty or missing.');
}
for (const file of assetFiles) {
  const rel = path.relative(PUBLIC_ASSETS, file).replace(/\\/g, '/');
  const stat = fs.statSync(file);
  if (stat.size > MAX_SINGLE_ASSET_BYTES) {
    errors.push(`Oversized asset (${(stat.size / 1024 / 1024).toFixed(2)} MB > 2 MB): ${rel}`);
  }
}

// 2. Files that must never reach the public repository
const tracked = execFileSync('git', ['ls-files', '--cached'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
for (const file of tracked) {
  if (/audio\/voices\/|cards\/faces\/|(^|\/)\.env($|\.(?!example$))/.test(file)) {
    errors.push(`Not allowed in the public repository: ${file}`);
  }
}

// 3. Card back + card sounds
if (!fs.existsSync(path.join(PUBLIC_ASSETS, 'cards', 'kammelhom-back.webp'))) {
  errors.push('Missing original card back: client/public/assets/cards/kammelhom-back.webp');
}
for (const [name, count] of [['card', 5], ['deal', 3], ['collect', 2]]) {
  for (let i = 1; i <= count; i++) {
    if (!fs.existsSync(path.join(PUBLIC_ASSETS, 'audio', `${name}${i}.wav`))) {
      errors.push(`Missing card sound: audio/${name}${i}.wav (run npm run sounds)`);
    }
  }
}

// 4. Disallow stretched background-size: 100% 100% in client/src code (ignoring comments/tests)
const srcFiles = walkFiles(CLIENT_SRC).filter(
  (f) => /\.(ts|tsx|css)$/.test(f) && !f.includes('__tests__')
);
for (const file of srcFiles) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
    if (/backgroundSize\s*:\s*['"]100%\s+100%['"]|background-size\s*:\s*100%\s+100%/i.test(line)) {
      const rel = path.relative(ROOT, file).replace(/\\/g, '/');
      errors.push(`Stretched background-size: 100% 100% detected at ${rel}:${idx + 1}`);
    }
  });
}

if (errors.length > 0) {
  console.error('❌ Asset & Hygiene Guard FAILED:\n');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `✅ Asset & Hygiene Guard PASSED (${assetFiles.length} assets).`
);
