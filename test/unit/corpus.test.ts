import { testCommand } from './run.js';

testCommand('parses the corpus in test/corpus as expected', ['script/tree-sitter', 'test'], 300_000);

testCommand(
  'parses inline declaration corpus cases with the native grammar',
  ['script/tree-sitter', 'test', '--grammar-path', 'inline'],
  300_000
);
