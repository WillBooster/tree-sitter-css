# @willbooster/tree-sitter-css

[![npm version](https://img.shields.io/npm/v/@willbooster/tree-sitter-css.svg)](https://www.npmjs.com/package/@willbooster/tree-sitter-css)
[![license](https://img.shields.io/npm/l/@willbooster/tree-sitter-css.svg)](https://www.npmjs.com/package/@willbooster/tree-sitter-css)
[![Test](https://github.com/WillBooster/tree-sitter-css/actions/workflows/test.yml/badge.svg)](https://github.com/WillBooster/tree-sitter-css/actions/workflows/test.yml)
[![Test rust](https://github.com/WillBooster/tree-sitter-css/actions/workflows/test-rust.yml/badge.svg)](https://github.com/WillBooster/tree-sitter-css/actions/workflows/test-rust.yml)
[![semantic-release](https://img.shields.io/badge/%20%20%F0%9F%93%A6%F0%9F%9A%80-semantic--release-e10079.svg)](https://github.com/semantic-release/semantic-release)
[![wbfy](https://img.shields.io/badge/wbfy-22.13.0-1e90ff.svg)](https://github.com/WillBooster/shared/tree/main/packages/wbfy)
[![crates.io](https://img.shields.io/crates/v/willbooster-tree-sitter-css.svg)](https://crates.io/crates/willbooster-tree-sitter-css)

CSS grammar for [tree-sitter](https://github.com/tree-sitter/tree-sitter), forked from
[tree-sitter/tree-sitter-css](https://github.com/tree-sitter/tree-sitter-css). We are grateful
to its authors and contributors. This is not an official release of that project.

This fork is based on upstream's version 0.23.2 grammar and generates the parser with the
[WillBooster/tree-sitter](https://github.com/WillBooster/tree-sitter) generator. The parser carries that fork's own ABI
number (`0x57420015`) and is generated and tested with that fork's 53.0.2 release. Upstream's tree-sitter runtime and WillBooster runtimes prior to 33.4.0 reject the ABI, and newer fork runtimes with a different minimum grammar ABI require a regenerated grammar.

The grammar and its scanner were rewritten for this fork, so the trees differ from upstream's.

### Tree

- A semicolon separates statements and belongs to none of them: a `declaration` or `import_statement` node ends before
  it. Blocks and stylesheets accept empty statements, and a stylesheet may consist of declarations such as `color: red`.
- A custom property accepts an empty value and `{}` blocks, which appear as `block_value` nodes. A name that starts with
  `--` and precedes a colon always starts a declaration, as CSS Syntax specifies, so `--x:hover {}` is no rule.
- `*` and `/` bind more tightly than `+` and `-` in `binary_expression` nodes.
- `@charset`, `@container`, `@import`, `@keyframes` (also with a vendor prefix), `@layer`, `@media`, `@namespace`,
  `@scope`, and `@supports` have nodes of their own; every other at-rule is an `at_rule` whose prelude consists of
  generic components.
- Tailwind CSS import options such as `@import "tailwindcss" prefix(tw) source(none);` appear as `call_expression` nodes,
  and the property of `--color-*: initial` is a `property_name`.
- `nesting_selector` contains the selector before `&`, as in `input&`, and the suffix that PostCSS plugins append to the
  parent selector, as in `&__title`.
- Legacy names with a star, such as `*display`, are single property names.
- `//` starts a `js_comment` at the start of the input and after whitespace, `;`, `{`, `}`, or another comment; elsewhere
  it belongs to a value, as in `http://example.com` or `a,//example.com`.
- `<!--` and `-->` are skipped wherever a comment is allowed and are absent from the tree.

Choose the declaration-list grammar for inputs such as HTML style attribute values. It is available as the
`tree-sitter-css_inline.wasm` language file and through the Rust crate's `LANGUAGE_INLINE` constant.

## Support Scope

This fork maintains only full parsing of open-source code, optimized for binary size and parse speed. The goal is a
correct tree, in linear time, for the open-source files that `script/parse-examples` pins. Syntax that none of those
files contains is out of scope and may yield `ERROR` or `MISSING` nodes or an incorrect tree; to get it supported, open
an issue that cites open-source code using it (repository, commit, path, and line). Any input parses without crashing or
failing to terminate. Invalid input may parse without `ERROR` or `MISSING` nodes. No queries (highlights, locals,
injections, tags) are shipped. Node types, field names, and the trees that error recovery produces may change; such
changes are released as new major versions. Unquoted URL values accept CSS escapes in the address, but
not in the function name `url`. Keywords that the grammar matches as fixed words, such as `and`, `from`, `to`, `of`, and
the names of the at-rules that have nodes of their own, are recognized only when spelled without CSS escapes;
an escaped spelling such as `\61nd` may produce an error. Escapes in identifiers, selectors, strings, and other values
are supported.

## Usage

The npm package ships `tree-sitter-css.wasm` for
[@willbooster/web-tree-sitter](https://www.npmjs.com/package/@willbooster/web-tree-sitter) (tested with version 53.0.2), which runs in Node.js, Bun, browsers, and Cloudflare Workers. In Node.js and Bun, load the grammar from its path:

```js
import { fileURLToPath } from 'node:url';

import { Language, Parser } from '@willbooster/web-tree-sitter';

await Parser.init();
const parser = new Parser();
const wasmPath = fileURLToPath(import.meta.resolve('@willbooster/tree-sitter-css/tree-sitter-css.wasm'));
parser.setLanguage(await Language.load(wasmPath));
const tree = parser.parse('.foo {\n  color: red;\n}\n');
```

In browsers, serve both `.wasm` files and load them by URL (the example uses Vite's `?url` imports):

```js
import cssUrl from '@willbooster/tree-sitter-css/tree-sitter-css.wasm?url';
import { Language, Parser } from '@willbooster/web-tree-sitter';
import runtimeUrl from '@willbooster/web-tree-sitter/web-tree-sitter.wasm?url';

await Parser.init({ locateFile: () => runtimeUrl });
const parser = new Parser();
parser.setLanguage(await Language.load(cssUrl));
```

Cloudflare Workers do not allow compiling Wasm at run time, so import both `.wasm` files as modules, with or without
Node.js compatibility:

```js
import css from '@willbooster/tree-sitter-css/tree-sitter-css.wasm';
import { Language, Parser } from '@willbooster/web-tree-sitter';
import runtime from '@willbooster/web-tree-sitter/web-tree-sitter.wasm';

await Parser.init({ wasmModule: runtime });
const parser = new Parser();
parser.setLanguage(await Language.load(css));
```

The package also ships `grammar.js` and the node types in `src/node-types.json`.

In Rust, depend on the [crate](https://crates.io/crates/willbooster-tree-sitter-css) and the tested
[willbooster-tree-sitter](https://crates.io/crates/willbooster-tree-sitter) runtime, version `53.0.2`. Because the
grammar crate depends only on `tree-sitter-language`, Cargo does not constrain the runtime version automatically:

```sh
cargo add willbooster-tree-sitter@=53.0.2 --rename tree-sitter
cargo add willbooster-tree-sitter-css --rename tree-sitter-css
```

```rust
let mut parser = tree_sitter::Parser::new();
parser.set_language(&tree_sitter_css::LANGUAGE.into())?;
let tree = parser.parse(".foo {\n  color: red;\n}\n").unwrap();
```

### Native release optimization

Native Rust release builds (optimization level 2 or 3) on macOS and Linux use Clang with the bundled profile to optimize
the stylesheet and inline declaration grammars with `-Os` when the matching `llvm-profdata` tool is available. Set
`TREE_SITTER_NATIVE_PGO=1` to require the optimization, or `TREE_SITTER_NATIVE_PGO=0` to disable it. Debug builds,
cross-compilation, Wasm targets, custom CFLAGS, and explicitly selected non-Clang compilers retain the standard build.
`LLVM_PROFDATA` can specify the matching profile converter.

To refresh the profile, run `script/train-native-pgo <runtime-checkout> <language> <input-file>...` with a
WillBooster/tree-sitter checkout of the version that `script/runtime-version` prints or later. Use language symbol
suffixes `css`, `css_inline`.
Train on representative input and evaluate performance on separate files.

## Development

```sh
mise install
bun install --frozen-lockfile
bun run test/ci-setup # installs Chromium for the browser test
bun run build/ci
bun run test
script/parse-examples
cargo test
```

The scripts and tests generate, build, test, and parse with `script/tree-sitter`, the tree-sitter CLI of the
WillBooster/tree-sitter runtime version locked in `Cargo.lock`, since the generator and the runtime of upstream's CLI are
not the ones this package ships with. Its first run downloads that CLI from the runtime's GitHub Release, or builds it
with `cargo` (whose build runs the CMake that `mise.toml` pins) when the download fails or the release has no binary that runs here. Run other CLI commands through it as
well (e.g. `script/tree-sitter parse file.css`).

`bun run generate` records a fresh generation profile from the applicable `test/corpus` cases and Git-tracked
files in `examples/`, then generates compact parser tables. The parser also embeds metadata from `tree-sitter.json`. After changing a grammar,
`tree-sitter.json`, a corpus case, or a tracked example,
regenerate and commit both `src/` and `inline/src/`. The inline parser uses its own `inline/test/corpus` profile. Stage added or removed examples with `git add -A examples` before generation so the profile uses the intended file list.
Profiles in `.tmp/generation-profiles/` are temporary and must not be committed. `bun run build-wasm`, `bun run build/ci`,
and the release build regenerate the parsers before compiling them.

`bun run test` runs:

- the corpus in `test/corpus`, with the native build and with the Wasm build (the first run downloads the WASI SDK);
- a check that the real-world CSS files in `examples/`, the checked-in ones and those of the cloned repositories, fail to
  parse exactly as listed in `script/known-failures.txt`. The first run clones the repositories. The example repositories are pinned to commits in
  `script/parse-examples`. After a grammar change or a moved pin alters that list, `script/parse-examples` rewrites it;
  review its diff before committing;
- recovery checks (`test/unit/recovery.test.ts`) for declarations inside unclosed blocks and rules after a missing
  semicolon;
- performance checks (`test/unit/performance.test.ts`) that CPU time and input reads grow linearly. These load the Wasm
  builds through @willbooster/web-tree-sitter;
- a check (`test/unit/runtimeVersion.test.ts`) that `@willbooster/web-tree-sitter` in `package.json` and
  `willbooster-tree-sitter` in `Cargo.lock` are the same version, since the Wasm tests run on the former and the Rust
  tests, the fuzzer, and the CLI on the latter;
- tests that load the Wasm build with @willbooster/web-tree-sitter in Chromium (`test/e2e/browser.test.ts`) and in
  Cloudflare Workers with and without Node.js compatibility (`test/e2e/workers.test.ts`).

The tests and `script/parse-examples` compile the parser into `.tmp/tree-sitter-lib` rather than the CLI's cache shared
by every checkout.

CI also runs these tests on Linux arm64, where the CLI compiles the parser and the scanner natively, and fuzzes the parser
with libFuzzer and sanitizers (`.github/workflows/robustness.yml`).

### References

- [CSS Syntax Guide](https://developer.mozilla.org/en-US/docs/Web/CSS/Syntax)
