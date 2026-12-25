// Packs each Lambda with everything it needs into one file: dist-lambda/<name>/index.mjs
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

for (const [file, { bytes }] of Object.entries(metafile.outputs)) {
  if (file.endsWith('.mjs')) console.log(`${file} ${(bytes / 1024 / 1024).toFixed(1)} MB`);
}
