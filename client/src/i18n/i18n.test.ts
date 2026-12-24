import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import '../online/english';
import { toEnglish } from './index';

import.meta.glob('../admin/english/*.ts', { eager: true });

const ROOT = path.resolve(process.cwd(), '..');
const SOURCES = ['client/src', 'server/src', 'packages/engine/src'];
const ARABIC = /[\u0600-\u06ff]/;
/** Texts matched in code, printed in the server log, or sent by mail or to Discord, and names that have their English beside them. */
const NOT_SHOWN = [/gameAudio\.ts$/, /server\/src\/index\.ts$/, /net\/words\.ts$/, /i18n\//, /online\/english\.ts$/, /admin\/english\//, /characters\.ts$/, /server\/src\/mail\//, /server\/src\/discord\//, /\/dev\//, /__tests__/];
/** Card rank names that no screen shows, and the button that switches back to Arabic. */
const UNUSED = new Set(['ولد', 'بنت', 'شايب', 'أكة', 'العربية', 'ع']);

/** A filled template holds a number, a name or a suit. */
const covered = (text: string) =>
  [text, text.replace(/1/g, '♠')].some((v) => !ARABIC.test(toEnglish(v.trim()) ?? v));

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name).replace(/\\/g, '/');
    if (NOT_SHOWN.some((skip) => skip.test(`${p}/`) || skip.test(p))) return [];
    return e.isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
}

/** Every Arabic text in a file; `${…}` in templates becomes 1. */
function texts(file: string): string[] {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isTemplateExpression(n)) {
      out.push(n.head.text + n.templateSpans.map((s) => `1${s.literal.text}`).join(''));
    } else if (ts.isStringLiteralLike(n)) out.push(n.text);
    else if (ts.isJsxText(n)) out.push(n.text.trim());
    ts.forEachChild(n, visit);
  };
  visit(source);
  return out.filter((s) => ARABIC.test(s));
}

describe('English text', () => {
  it('covers every Arabic text in the client, server and engine', () => {
    const missing = SOURCES.flatMap((dir) => files(path.join(ROOT, dir))).flatMap((file) =>
      texts(file)
        .filter((text) => !UNUSED.has(text))
        .filter((text) => !covered(text))
        .map((text) => `${path.relative(ROOT, file)}: ${text}`)
    );
    expect(missing).toEqual([]);
  });

  it('translates calls, results and chat lines, and leaves names alone', () => {
    expect(toEnglish('حكم ♠')).toBe('Hokm ♠');
    expect(toEnglish('سرا + خمسين!')).toBe('Sira + Fifty!');
    expect(toEnglish('قيد صحيح (قاطع) في الأكلة 3')).toBe("Correct Qayd (Didn't follow suit) in trick 3");
    expect(toEnglish('انضم خالد إلى الجلسة')).toBe('خالد joined the table');
  });
});
