// Packs each Lambda with everything it needs into one file: dist-lambda/<name>/index.mjs
import { copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const NAMES = ['players', 'admin', 'worker'];

const { metafile } = await build({
  absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
  entryPoints: NAMES.map((name) => ({ in: `src/lambda/${name}.ts`, out: `${name}/index` })),
  outdir: 'dist-lambda',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // Names stay readable in the error log
  minifyWhitespace: true,
  minifySyntax: true,
  legalComments: 'linked',
  metafile: true,
  // Older packages still load the parts of Node with `require`
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'warning',
});

// It answers /admin itself, with one of the two. The tests run without a built client; infra/deploy.sh insists on them
for (const page of ['admin.html', '404.html']) {
  const from = new URL(`../client/dist/${page}`, import.meta.url);
  if (existsSync(from)) copyFileSync(from, new URL(`dist-lambda/admin/${page}`, import.meta.url));
}

for (const [file, { bytes }] of Object.entries(metafile.outputs)) {
  if (file.endsWith('.mjs')) console.log(`${file} ${(bytes / 1024 / 1024).toFixed(1)} MB`);
}
