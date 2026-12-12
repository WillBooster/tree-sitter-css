import path from 'node:path';

import { Language, Parser } from '@willbooster/web-tree-sitter';
import { expect, test } from 'vitest';

await Parser.init();
const stylesheet = await Language.load(path.join(import.meta.dirname, '../../tree-sitter-css.wasm'));
const inline = await Language.load(path.join(import.meta.dirname, '../../tree-sitter-css_inline.wasm'));

test.each([
  ['.before {}\n', 'layer.b'],
  ['.before {}\n', 'a > b'],
  ['.before {}\n', 'layer > b'],
  ['@import "a"', 'from.b'],
  ['@import "a" layer(x)', 'to > b'],
])('keeps the full selector after %s and an unfinished comment: %s', (prefix, selector) => {
  const parser = new Parser().setLanguage(stylesheet);
  const tree = parser.parse(`${prefix} /* unfinished;\n${selector} {}`)!;
  try {
    expect(tree.rootNode.hasError).toBe(true);
    expect(tree.rootNode.lastNamedChild?.firstNamedChild?.text).toBe(selector);
  } finally {
    tree.delete();
    parser.delete();
  }
});

test.each([
  ['a /* x\nb {}', 'descendant_selector'],
  ['a /* x\n* > b {}', 'child_selector'],
  ['a, /* x\nb {}', 'selectors'],
  ['a > /* x\nb {}', 'child_selector'],
  ['p { a /* x\nb:hover {} }', 'descendant_selector'],
])('keeps the complete selector in %s', (source, kind) => {
  const parser = new Parser().setLanguage(stylesheet);
  const tree = parser.parse(source)!;
  try {
    const selector = tree.rootNode.descendantsOfType(kind)[0]!;
    expect(selector.descendantsOfType('tag_name').map((node) => node.text)).toEqual(['a', 'b']);
    expect(selector.descendantsOfType('ERROR')[0]?.text).toBe('/* x');
  } finally {
    tree.delete();
    parser.delete();
  }
});

test.each(['from', '50%', '100%', '50.5%', 'to'])('keeps the %s keyframe after an unfinished comment', (selector) => {
  const parser = new Parser().setLanguage(stylesheet);
  const tree = parser.parse(`@keyframes x { 0% { opacity: 1 } /* unfinished\n${selector} { opacity: 0 } } b {}`)!;
  try {
    expect(tree.rootNode.descendantsOfType('keyframe_block').map((node) => node.text)).toEqual([
      '0% { opacity: 1 }',
      `${selector} { opacity: 0 }`,
    ]);
  } finally {
    tree.delete();
    parser.delete();
  }
});

for (const [name, language, prefix, suffix] of [
  ['stylesheet', stylesheet, 'a { ', ' }'],
  ['inline', inline, '', ''],
] as const) {
  test(`${name} keeps apparent declarations inside a closed multiline comment`, () => {
    const parser = new Parser().setLanguage(language);
    const comment = '/* unfinished\ndisplay: block; */';
    const tree = parser.parse(`${prefix}color: red ${comment}; width: 1px;${suffix}`)!;
    try {
      expect(tree.rootNode.hasError).toBe(false);
      expect(tree.rootNode.descendantsOfType('comment').map((node) => node.text)).toEqual([comment]);
      expect(tree.rootNode.descendantsOfType('property_name').map((node) => node.text)).toEqual(['color', 'width']);
    } finally {
      tree.delete();
      parser.delete();
    }
  });

  test.each(['\n', '\r\n', '\r', '\f'])(`${name} resumes declarations after %j`, (newline) => {
    const parser = new Parser().setLanguage(language);
    const tree = parser.parse(`${prefix}color: red /* unfinished${newline}display: block;${suffix}`)!;
    try {
      expect(tree.rootNode.hasError).toBe(true);
      expect(tree.rootNode.descendantsOfType('declaration').map((node) => node.text)).toEqual([
        'color: red',
        'display: block;',
      ]);
    } finally {
      tree.delete();
      parser.delete();
    }
  });

  test.each([' .a/*\n', ' .a /*\n', ' .a/*\r\n', ' .a /*\r\n'])(
    `${name} reads repeated unfinished function arguments %j in linear time`,
    (argument) => {
      const parser = new Parser().setLanguage(language);
      const reads = (count: number): number => {
        const source = prefix + 'b:f(' + argument.repeat(count);
        let calls = 0;
        const tree = parser.parse((offset) => {
          calls++;
          return source.slice(offset, offset + 32);
        })!;
        try {
          expect(tree.rootNode.endIndex).toBe(source.length);
          expect(tree.rootNode.hasError).toBe(true);
          return calls;
        } finally {
          tree.delete();
        }
      };
      try {
        expect(reads(2048)).toBeLessThan(3 * reads(1024));
      } finally {
        parser.delete();
      }
    }
  );

  test.each(['url(https://x/a.svg)', String.raw`u\72l(https://x/a\)b.svg)`, String.raw`\75 rl(https://x/a.svg)`])(
    `${name} keeps the property after an unfinished comment following %s`,
    (url) => {
      const parser = new Parser().setLanguage(language);
      const background = `background: ${url} no-repeat`;
      const tree = parser.parse(`${prefix}${background} /* u\n display: block;${suffix}`)!;
      try {
        expect(tree.rootNode.hasError).toBe(true);
        expect(tree.rootNode.descendantsOfType('declaration').map((node) => node.text)).toEqual([
          background,
          'display: block;',
        ]);
        expect(tree.rootNode.descendantsOfType('url_value')[0]?.text).toBe(url);
      } finally {
        tree.delete();
        parser.delete();
      }
    }
  );
}

test.each([
  ['a', '> b {}', 'child_selector'],
  ['a[foo', '] {}', 'attribute_selector'],
])('keeps closed comments before an unfinished one in %s', (prefix, suffix, kind) => {
  const parser = new Parser().setLanguage(stylesheet);
  const tree = parser.parse(`${prefix} /* closed */ /* unfinished\n${suffix}`)!;
  try {
    const selector = tree.rootNode.descendantsOfType(kind)[0]!;
    expect(selector.descendantsOfType('comment').map((node) => node.text)).toEqual(['/* closed */']);
    expect(selector.descendantsOfType('ERROR')[0]?.text).toBe('/* unfinished');
  } finally {
    tree.delete();
    parser.delete();
  }
});
