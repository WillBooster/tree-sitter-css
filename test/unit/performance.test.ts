import fs from 'node:fs';
import path from 'node:path';

import { Language, Parser } from '@willbooster/web-tree-sitter';
import { expect, test } from 'vitest';

const Root = path.join(import.meta.dirname, '../..');
const WasmPath = path.join(Root, 'tree-sitter-css.wasm');
const InlineWasmPath = path.join(Root, 'tree-sitter-css_inline.wasm');
await Parser.init();
const parser = new Parser();
const stylesheet = await Language.load(WasmPath);
const inline = await Language.load(InlineWasmPath);

test('uses Wasm builds built from the current parsers', () => {
  const shared = Math.max(newestMtime('grammar.js'), newestMtime('tree-sitter.json'), newestMtime('src'));
  const inlineSources = Math.max(shared, newestMtime('inline/grammar.js'), newestMtime('inline/src'));
  const message = 'the grammar or src/ changed after the Wasm build was built; run `bun run build/ci`';
  expect(shared > fs.statSync(WasmPath).mtimeMs, message).toBe(false);
  expect(inlineSources > fs.statSync(InlineWasmPath).mtimeMs, message).toBe(false);
});

const inputs: [name: string, unit: string, prefix?: string, suffix?: string][] = [
  ['rules', 'a:hover, .b > c { d: e; }\n'],
  ['nested blocks', 'a{'],
  ['declarations that may start selectors', 'a:b;', 'x{', '}'],
  ['selectors that may start declarations', 'a:b{}', 'x{', '}'],
  ['names before colons without an end', 'a:b '],
  ['block comments between statements', '/**/ ', 'a{', 'b:c}'],
  ['block comments in a selector', '/**/ ', 'a ', '{}'],
  ['block comments after a value', '/**/ ', 'a{b:c ', '}'],
  ['line comments after a value', '// c\n', 'a{b:c ', '}'],
  ['minified URLs without quotes', '--x:https://a.test/b;', 'a{', '}'],
  ['unterminated block comments', 'a /*'],
  ['HTML comment markers', '--><!--', 'a{b:c ', '}'],
  ['unfinished arithmetic', '1 * ', 'a{b:', '}'],
  ['nested functions', 'f(', 'a{b:'],
  ['nested at-rule preludes', '([{', '@a '],
  ['unfinished import conditions', '@import "x" supports(a: b\n.r { c: d; }\n'],
  ['selector recovery', '>)/* x\n'],
  ['comment recovery', 'a /**/|'],
  ['star property recovery', '*a:b{'],
  ['bracket recovery', '-->['],
  ['pseudo-class recovery', 'a:not(a:b]'],
  ['pseudo-class recovery before slashes', '#a://x)', '@a ', '\n.z {}'],
  ['slashes in strings of an unclosed function', '": //"', 'a{x:f(', '\n.z {}'],
  ['block comments in an unclosed string', '"@media @import --x/*', 'a{', '*/'],
  ['nesting selectors after comments', 'sa/**/a:&', '', '{}'],
  ['unmatched brackets in a prelude', '--x: a:b)', '@m '],
];

test.each(inputs)('parses %s in linear time', { timeout: 120_000 }, (_name, unit, prefix = '', suffix = '') => {
  parser.setLanguage(stylesheet);
  expectLinearTime(prefix, unit, suffix);
});

const inlineInputs: typeof inputs = [
  ['declarations', 'a:b;'],
  ['names before slashes', ';a//'],
  ['slashes after unmatched brackets', '];//x]', 'a:f(', '\n.z {}'],
  ['slashes before carriage returns', '];//a\r;', 'a:f(', '\n.z {}'],
  ['unclosed parentheses before a block', 'a:(;', '', '{'],
  ['unclosed brackets before a block', 'a:[;', '', '{}'],
];

test.each(inlineInputs)(
  'parses inline %s in linear time',
  { timeout: 120_000 },
  (_name, unit, prefix = '', suffix = '') => {
    parser.setLanguage(inline);
    expectLinearTime(prefix, unit, suffix);
  }
);

function newestMtime(name: string): number {
  const root = path.join(Root, name);
  const children = fs.statSync(root).isDirectory() ? fs.readdirSync(root, { recursive: true, encoding: 'utf8' }) : [];
  return Math.max(...['', ...children].map((child) => fs.statSync(path.join(root, child)).mtimeMs));
}

function expectLinearTime(prefix: string, unit: string, suffix: string): void {
  const small = prefix + unit.repeat(1000) + suffix;
  const large = prefix + unit.repeat(8000) + suffix;
  expect(countReads(large) / countReads(small)).toBeLessThan(16);
  // Only the numerator can stop early. A faster small sample could still turn a pass into a failure.
  const limit = 28 * fastestCpuTime(small);
  expect(fastestCpuTime(large, limit)).toBeLessThan(limit);
}

function countReads(source: string): number {
  let reads = 0;
  parser
    .parse((offset) => {
      reads++;
      return source.slice(offset, offset + 32);
    })!
    .delete();
  return reads;
}

// Thread CPU time excludes unrelated concurrent work, and the fastest sample excludes most compilation and collection.
function fastestCpuTime(source: string, stopBelow = 0): number {
  let fastest = Infinity;
  for (let sample = 0; sample < 5; sample++) {
    let time = 0;
    let iterations = 0;
    while (time < 5000) {
      const start = process.threadCpuUsage();
      parser.parse(source)!.delete();
      const { system, user } = process.threadCpuUsage(start);
      time += system + user;
      iterations++;
    }
    fastest = Math.min(fastest, time / iterations);
    if (fastest < stopBelow) break;
  }
  return fastest;
}
