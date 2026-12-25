import fs from 'node:fs';
import path from 'node:path';

import { Language, Parser } from '@willbooster/web-tree-sitter';
import { expect, test } from 'vitest';

import { generationInputMtime } from '../helpers/generationInputs.js';

const Root = path.join(import.meta.dirname, '../..');
const WasmPath = path.join(Root, 'tree-sitter-css.wasm');
await Parser.init();
const parser = new Parser();
parser.setLanguage(await Language.load(WasmPath));

test('uses a Wasm build built from the current parser', () => {
  const sources = ['grammar.js', 'src/parser.c', 'src/scanner.c', 'src/lexer.h', 'src/tree_sitter/parser.h'].map(
    (name) => fs.statSync(path.join(Root, name)).mtimeMs
  );
  expect(
    Math.max(generationInputMtime(Root), ...sources) > fs.statSync(WasmPath).mtimeMs,
    'generation inputs or src/ changed after the Wasm build was built; run `bun run build/ci`'
  ).toBe(false);
});

// Thread CPU time excludes unrelated concurrent test work; batching avoids zero-duration Linux samples.
// Fastest alternating samples limit scheduler/GC noise while retaining a ratio sensitive to superlinear growth.
test.each([
  ['unexpected value punctuation', 'a { b: ) }\n', '', '', true],
  ['comment punctuation before a delimiter value', 'a { b: /* }; : { */ ? }\n', '', '', false],
  ['comment punctuation before an invalid closer', 'a { b: /* }; : { */ ] }\n', '', '', true],
  ['comment braces inside one delimiter-value block', 'b:/*{*/?', 'a{', '}', false],
  ['comment braces inside one malformed block', 'b:/*{*/]', 'a{', '}', true],
  ['unterminated comments after dot components', ' .a/*', 'a{b:f(', '', true],
  ['ampersand components in function arguments', '& word ', 'a { b: f(', '); } .after {}', false],
  ['asterisk components in function arguments', '* word ', 'a { b: f(', '); } .after {}', false],
  ['dot components in function arguments', '.token ', 'a { b: f(', '); } .after {}', false],
  ['generic prelude with scheme-like components', 'a+', '.a { @apply ', 'a; color: red; }', false],
  ['generic pseudo-argument name runs', 'a ', ':foo(', ') {}', false],
  ['function name runs in a declaration', 'a ', 'a { x: f(', '); }', false],
  ['generic pseudo-argument universal descendants', 'a * ', ':foo(', 'a) {}', false],
  ['a nested selector name after a declaration without a semicolon', 'd', 'a { b:c\n', ' {} }', false],
  ['a name before a malformed escape', 'd', 'a { b:c\n', '\\\n {} }', true],
  ['a name before a backslash at the end', 'd', 'a { b:c\n', '\\', true],
])('parses %s in linear time', { timeout: 60_000 }, (_name, source, prefix, suffix, hasError) => {
  const small = prefix + source.repeat(2000) + suffix;
  const large = prefix + source.repeat(20_000) + suffix;
  expect(parseGrowth(small, large, hasError)).toBeLessThan(18);
});

test.each(['>)/* x\n', '>) /* x\n'])('bounds repeated selector recovery for %j', { timeout: 60_000 }, (line) => {
  // Recovery of the first few hundred lines costs a tenth as much per line, so smaller inputs show a growth that ends.
  expect(parseGrowth(line.repeat(1024), line.repeat(4096), true)).toBeLessThan(8);
});

test.each([
  ['descendant', '@scope (a ', '.b) {} .after {}'],
  ['trailing', '@scope (a ', ') {} .after {}'],
  ['attribute', '@scope ([a ', ']) {} .after {}'],
  ['nested selector', '@scope (:has(a ', ')) {} .after {}'],
  ['child', '@scope (a ', '> b) {} .after {}'],
  ['sibling', '@scope (a ', '~ b) {} .after {}'],
  ['adjacent sibling', '@scope (a ', '+ b) {} .after {}'],
  ['attribute flag', '@scope ([a="x" ', 'i]) {} .after {}'],
  ['attribute operator', '@scope ([a ', '= "x"]) {} .after {}'],
  ['selector list', '@scope (a ', ', b) {} .after {}'],
  ['leading scope', '@scope ( ', '.a) {} .after {}'],
  ['leading attribute', '@scope ([ ', 'a]) {} .after {}'],
  ['leading function', '@scope (:has( ', 'a)) {} .after {}'],
  ['nth clause', '@scope (:nth-child(2n ', 'of .a)) {} .after {}'],
  ['nth selector', '@scope (:nth-child(2n of ', '.a)) {} .after {}'],
  ['selector query', '@scope { @supports selector(a ', ') { .x {} } } .after {}'],
])('parses repeated %s scope comments in linear time', { timeout: 30_000 }, (_name, prefix, suffix) => {
  const small = prefix + '/**/ '.repeat(1000) + suffix;
  const large = prefix + '/**/ '.repeat(4000) + suffix;
  expect(parseGrowth(small, large, false)).toBeLessThan(8);
  const tree = parser.parse(large)!;
  try {
    expect(tree.rootNode.firstNamedChild?.type).toBe('scope_statement');
    expect(tree.rootNode.descendantsOfType('comment')).toHaveLength(4000);
    expect(tree.rootNode.lastNamedChild?.text).toBe('.after {}');
  } finally {
    tree.delete();
  }
});

test.each(['&', '*'])(
  'parses nested %s prefixes before a malformed brace in linear time',
  { timeout: 30_000 },
  (prefix) => {
    const source = (count: number): string =>
      'a { --x: f(' + `${prefix} f(`.repeat(count) + '{' + ')'.repeat(count + 1) + '; } .after {}';
    expect(parseGrowth(source(1000), source(4000), true)).toBeLessThan(8);
  }
);

test.each(
  ['a { --x: f(', 'a { --x: (', 'a { --x: [', '@media (a: ', '@supports (a: ', 'a { color: '].flatMap((opening) =>
    [
      '1 * ',
      '+.5 * ',
      '-1e2px * ',
      '1 * /**/ ',
      'a * ',
      'var(--a) * ',
      '"a" * ',
      '#fff * ',
      'f(2) * ',
      '-a * ',
      '1 * a * ',
    ].map((term) => [opening, term])
  )
)('unfinished arithmetic in %s with %s has linear input read growth', (opening, term) => {
  const source = (count: number): string => `${opening}${term.repeat(count)}{} }`;
  const selector = opening === 'a { color: ' && (term === 'a * ' || term === '-a * ');
  expect(parseReadCount(source(3200), !selector) / parseReadCount(source(800), !selector)).toBeLessThan(8);
});

test.each(['<!--', '-->', '<!--\n'])(
  'hash tails across repeated HTML marker extras %j have linear input read growth',
  (marker) => {
    const source = (count: number): string => `a { --x: #abc ${marker.repeat(count)}//\n1; }`;
    expect(parseReadCount(source(400), false) / parseReadCount(source(100), false)).toBeLessThan(8);
  }
);

test.each(
  ['1', '1px', 'word', 'f(x)', '#abc'].flatMap((value) =>
    ['/**/ ', '<!-- ', '--> '].flatMap((extra) => ['; }', '}', ', 2; }', ''].map((ending) => [value, extra, ending]))
  )
)('trailing declaration extras retain linear public input-read growth: %s %j %j', (value, extra, ending) => {
  const source = (count: number): string => `a { x: ${value} ${extra.repeat(count)}${ending}`;
  expect(parseReadCount(source(400), !ending) / parseReadCount(source(100), !ending)).toBeLessThan(8);
});

test.each(
  ['x', '--x'].flatMap((property) =>
    ['/**/ ', '<!-- ', '--> '].flatMap((extra) => ['; }', '}', ''].map((ending) => [property, extra, ending]))
  )
)('empty declaration extras retain linear input reads: %s %j %j', (property, extra, ending) => {
  const source = (count: number): string => `a { ${property}: ${extra.repeat(count)}${ending}`;
  const hasError = property === 'x' || !ending;
  expect(parseReadCount(source(400), hasError) / parseReadCount(source(100), hasError)).toBeLessThan(8);
});

test.each(
  ['1', '1px solid'].flatMap((value) =>
    [' /**/\n', ' <!--\n', ' -->\n'].flatMap((extra) =>
      [':hover', '> b', '@media x'].map((prelude) => [value, extra, prelude])
    )
  )
)('extras before a recovered nested rule retain linear input reads: %s %j %s', (value, extra, prelude) => {
  const source = (count: number): string => `a { x: ${value}${extra.repeat(count)} ${prelude} {} }`;
  expect(parseReadCount(source(400), true) / parseReadCount(source(100), true)).toBeLessThan(8);
});

test('repeated unfinished import conditions parse in linear time', { timeout: 60_000 }, () => {
  expect(parseGrowth(repeatedImportInput(250), repeatedImportInput(1000), true)).toBeLessThan(8);
});

function parseReadCount(source: string, hasError: boolean): number {
  let reads = 0;
  const tree = parser.parse((offset) => {
    reads++;
    return source.slice(offset, offset + 32);
  })!;
  try {
    expect(tree.rootNode.hasError).toBe(hasError);
    expect(tree.rootNode.endIndex).toBe(source.length);
    return reads;
  } finally {
    tree.delete();
  }
}

function parseGrowth(small: string, large: string, expectedError: boolean): number {
  parseCpuTime(large, expectedError);
  parseCpuTime(large, expectedError);
  let iterations = 1;
  let smallFastest = 0;
  let largeFastest = Infinity;
  while (smallFastest < 20_000) {
    smallFastest = Infinity;
    largeFastest = Infinity;
    for (let run = 0; run < 5; run++) {
      smallFastest = Math.min(smallFastest, parseCpuTime(small, expectedError, iterations));
      largeFastest = Math.min(largeFastest, parseCpuTime(large, expectedError, iterations));
    }
    if (smallFastest < 20_000) iterations *= 2;
  }
  return largeFastest / smallFastest;
}

function repeatedImportInput(count: number): string {
  return Array.from(
    { length: count },
    (_, index) => `@import "x${index}" supports(a: b\n.r${index} { color: red; padding: 1px; }\n`
  ).join('');
}

function parseCpuTime(source: string, expectedError: boolean, iterations = 1): number {
  const start = process.threadCpuUsage();
  let hasUnexpectedError = false;
  for (let iteration = 0; iteration < iterations; iteration++) {
    const tree = parser.parse(source);
    if (!tree) throw new Error('The parser returned no tree');
    hasUnexpectedError ||= tree.rootNode.hasError !== expectedError;
    tree.delete();
  }
  const { system, user } = process.threadCpuUsage(start);
  expect(hasUnexpectedError).toBe(false);
  return system + user;
}
