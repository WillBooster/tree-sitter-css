/**
 * @file CSS grammar for tree-sitter
 * @author Max Brunsfeld <maxbrunsfeld@gmail.com>
 * @author Amaan Qureshi <amaanq12@gmail.com>
 * @license MIT
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// Six digits end an escape in CSS; not counting them keeps every name token small.
const escape = /\\([0-9a-fA-F]+[ \t\r\n\f]?|[^0-9a-fA-F\r\n\f])/;
const nameStart = choice(/[a-zA-Z_\u00A1-\u{10FFFF}]/u, escape);
const nameCharacter = choice(/[a-zA-Z0-9_\u00A1-\u{10FFFF}-]/u, escape);
const comparison = choice('<', '<=', '>', '>=', '=');

module.exports = grammar({
  name: 'css',

  word: $ => $.identifier,

  extras: $ => [
    /[\s\u00A0]/,
    $.comment,
    $.js_comment,
    $._html_comment_marker,
    $._line_comment_ahead,
  ],

  externals: $ => [
    $.comment,
    $.js_comment,
    $._descendant_operator,
    $.property_name,
    $._rule_start,
    $._line_comment_ahead,
    $.__error_recovery,
  ],

  inline: $ => [
    $._block_statement,
    $._statement,
  ],

  rules: {
    stylesheet: $ => statements($),

    // Statements that end with a block.
    _block_statement: $ => choice(
      $.rule_set,
      $.media_statement,
      $.supports_statement,
      $.container_statement,
      $.layer_statement,
      $.scope_statement,
      $.keyframes_statement,
      $.at_rule,
    ),

    // Statements that a semicolon separates from the next one.
    _statement: $ => choice(
      $.declaration,
      $.import_statement,
      $.charset_statement,
      $.namespace_statement,
      alias($._layer_names, $.layer_statement),
      alias($._at_rule_without_block, $.at_rule),
    ),

    block: $ => seq('{', statements($), '}'),

    // At-rules

    import_statement: $ => seq(
      atKeyword('@import'),
      choice($.string_value, $.url_value, $.call_expression),
      optional(choice($.import_layer, alias(keyword('layer'), $.import_layer))),
      optional($.import_supports),
      optional(seq(sep1(',', $._query), repeat($._query))),
    ),

    import_layer: $ => seq(alias(keyword('layer'), 'layer'), token.immediate('('), $.layer_name, ')'),

    import_supports: $ => seq(
      alias(keyword('supports'), 'supports'),
      token.immediate('('),
      $._condition,
      ')',
    ),

    charset_statement: $ => seq(atKeyword('@charset'), $.string_value),

    namespace_statement: $ => seq(
      atKeyword('@namespace'),
      optional(alias($.identifier, $.namespace_name)),
      choice($.string_value, $.url_value, $.call_expression),
    ),

    media_statement: $ => seq(atKeyword('@media'), sep(',', $._query), $.block),

    supports_statement: $ => seq(atKeyword('@supports'), $._query, $.block),

    container_statement: $ => seq(
      atKeyword('@container'),
      sep1(',', choice(
        $._query,
        seq(alias($.identifier, $.container_name), $._query),
      )),
      $.block,
    ),

    layer_statement: $ => seq(atKeyword('@layer'), optional($.layer_name), $.block),

    _layer_names: $ => seq(atKeyword('@layer'), sep1(',', $.layer_name)),

    layer_name: $ => prec.right(sep1('.', $.identifier)),

    scope_statement: $ => seq(
      atKeyword('@scope'),
      optional(seq('(', field('start', $.selectors), ')')),
      optional(seq(alias(keyword('to'), 'to'), '(', field('end', $.selectors), ')')),
      $.block,
    ),

    keyframes_statement: $ => seq(
      choice(atKeyword('@keyframes'), alias(/@-[a-z]+-keyframes/i, $.at_keyword)),
      alias(choice($.identifier, $.string_value), $.keyframes_name),
      $.keyframe_block_list,
    ),

    keyframe_block_list: $ => seq('{', repeat($.keyframe_block), '}'),

    keyframe_block: $ => seq(
      sep1(',', choice(
        $.from,
        $.to,
        seq(optional(alias($.identifier, $.timeline_range_name)), choice($.integer_value, $.float_value)),
      )),
      $.block,
    ),

    from: _ => keyword('from'),
    to: _ => keyword('to'),

    at_rule: $ => seq($._at_rule_without_block, $.block),

    _at_rule_without_block: $ => seq($.at_keyword, repeat($._prelude_component)),

    at_keyword: _ => token(seq('@', repeat1(nameCharacter))),

    _prelude_component: $ => choice(
      $.at_rule_value,
      alias(choice(',', ':'), $.at_rule_delimiter),
      $.string_value,
      $.url_value,
      $.at_rule_parenthesized,
      $.at_rule_bracketed,
    ),

    at_rule_value: _ => token(choice(
      '/',
      repeat1(choice(/[^\s"'(),\/:;\[\]{}\\]/, escape, /\/[^\s"'(),\/:;\[\]{}\\*]/)),
    )),

    at_rule_parenthesized: $ => seq('(', repeat($._nested_prelude_component), ')'),

    at_rule_bracketed: $ => seq('[', repeat($._nested_prelude_component), ']'),

    at_rule_braced: $ => seq('{', repeat($._nested_prelude_component), '}'),

    _nested_prelude_component: $ => choice(
      $._prelude_component,
      $.at_rule_braced,
      alias(';', $.at_rule_delimiter),
    ),

    // Queries

    _query: $ => choice(
      alias($.identifier, $.keyword_query),
      $.feature_query,
      $.range_query,
      $.selector_query,
      $.style_query,
      $.call_expression,
      $.parenthesized_query,
      $.unary_query,
      $.binary_query,
    ),

    _condition: $ => choice($._feature, $._range, $._query),

    feature_query: $ => seq('(', $._feature, ')'),

    _feature: $ => seq(alias($.identifier, $.feature_name), ':', repeat(choice($._value, $.block_value)), optional($.important)),

    range_query: $ => seq('(', $._range, ')'),

    _range: $ => seq($._range_operand, comparison, $._range_operand, optional(seq(comparison, $._range_operand))),

    _range_operand: $ => choice(
      alias($.identifier, $.feature_name),
      $.integer_value,
      $.float_value,
      $.ratio_value,
      $.call_expression,
    ),

    ratio_value: $ => seq(choice($.integer_value, $.float_value), '/', choice($.integer_value, $.float_value)),

    parenthesized_query: $ => seq('(', $._query, ')'),

    style_query: $ => seq(alias(keyword('style'), 'style'), token.immediate('('), $._condition, ')'),

    selector_query: $ => seq(alias(keyword('selector'), 'selector'), token.immediate('('), $._selector, ')'),

    // `not` and `only` apply to the whole media query `not screen and (color)`.
    unary_query: $ => seq(choice(alias(keyword('not'), 'not'), alias(keyword('only'), 'only')), $._query),

    binary_query: $ => prec.left(1, seq(
      $._query,
      choice(alias(keyword('and'), 'and'), alias(keyword('or'), 'or')),
      $._query,
    )),

    // Selectors

    rule_set: $ => seq(optional($._rule_start), $.selectors, $.block),

    selectors: $ => sep1(',', $._selector),

    _selector: $ => choice(
      $.universal_selector,
      alias($.identifier, $.tag_name),
      $.nesting_selector,
      $.class_selector,
      $.id_selector,
      $.attribute_selector,
      $.pseudo_class_selector,
      $.pseudo_element_selector,
      $.namespace_selector,
      $.descendant_selector,
      $.child_selector,
      $.sibling_selector,
      $.adjacent_sibling_selector,
    ),

    // Rules for old Internet Explorer end a compound selector with `*`, as in `v\\:*`.
    universal_selector: $ => prec(1, seq(optional($._selector), '*')),

    // PostCSS plugins append a suffix to the parent selector, as in `&__title` and `&-open`.
    nesting_selector: $ => prec(1, seq(optional($._selector), '&', optional($.nesting_suffix))),

    nesting_suffix: _ => token.immediate(repeat1(nameCharacter)),

    class_selector: $ => prec(1, seq(optional($._selector), '.', alias($.identifier, $.class_name))),

    id_selector: $ => prec(1, seq(optional($._selector), alias($.hash_value, $.id_name))),

    attribute_selector: $ => prec(1, seq(
      optional($._selector),
      '[',
      alias(choice($.identifier, $.namespace_selector), $.attribute_name),
      optional(seq(
        choice('=', '~=', '^=', '|=', '*=', '$='),
        choice($.string_value, $.integer_value, $.float_value, alias($.identifier, $.plain_value)),
        optional(alias($.identifier, $.attribute_flag)),
      )),
      ']',
    )),

    pseudo_class_selector: $ => prec(1, seq(
      optional($._selector),
      ':',
      choice(
        seq(alias($.identifier, $.class_name), optional(alias($.pseudo_arguments, $.arguments))),
        seq(
          alias(choice(...['child', 'last-child', 'of-type', 'last-of-type'].map(name => keyword(`nth-${name}`))), $.class_name),
          alias($.nth_arguments, $.arguments),
        ),
      ),
    )),

    pseudo_element_selector: $ => prec(1, seq(
      optional($._selector),
      '::',
      alias($.identifier, $.tag_name),
      optional(alias($.pseudo_arguments, $.arguments)),
    )),

    pseudo_arguments: $ => seq(
      token.immediate('('),
      sep(',', choice($._selector, $.string_value, $.integer_value)),
      ')',
    ),

    nth_arguments: $ => seq(
      token.immediate('('),
      choice(alias($.identifier, $.plain_value), $.integer_value, alias($.nth_expression, $.plain_value)),
      optional(seq(alias(keyword('of'), 'of'), sep1(',', $._selector))),
      ')',
    ),

    nth_expression: _ => token(prec(1, /[+-]?\d*n(\s*[+-]\s*\d+)?/i)),

    namespace_selector: $ => seq(
      optional(choice(alias($.identifier, $.tag_name), alias('*', $.universal_selector))),
      '|',
      choice(alias($.identifier, $.tag_name), alias('*', $.universal_selector)),
    ),

    descendant_selector: $ => prec.left(seq($._selector, $._descendant_operator, $._selector)),
    child_selector: $ => combinatorSelector($, '>'),
    sibling_selector: $ => combinatorSelector($, '~'),
    adjacent_sibling_selector: $ => combinatorSelector($, '+'),

    // Declarations

    declaration: $ => seq(
      $.property_name,
      ':',
      repeat(choice(',', $._value, $.block_value)),
      optional($.important),
    ),

    important: _ => token(seq('!', /\s*[a-zA-Z]+/)),

    block_value: $ => seq('{', nestedValues($), '}'),

    _value: $ => choice(
      $._operand,
      $.binary_expression,
      prec(-1, alias(choice(
        '/', '+', '-', '*', '<', '>', '=', ':', '.', '|', '&', '~', '^', '$', '%', '?', '#', '@', '`', '\\',
      ), $.plain_value)),
    ),

    _operand: $ => choice(
      alias(choice($.identifier, $.at_keyword), $.plain_value),
      $.plain_value,
      $.color_value,
      $.hash_value,
      $.integer_value,
      $.float_value,
      $.string_value,
      $.url_value,
      $.call_expression,
      $.parenthesized_value,
      $.grid_value,
    ),

    binary_expression: $ => {
      const operand = choice($._operand, $.binary_expression);
      // Without a right operand, the operator ends a custom property value, as in `--x: a *`.
      const expression = (precedence, operator) => choice(
        prec.left(precedence, seq(operand, operator, operand)),
        prec.right(precedence, seq(operand, operator)),
      );
      return choice(expression(2, choice('+', '-')), expression(3, choice('*', '/')));
    },

    parenthesized_value: $ => seq('(', nestedValues($), ')'),

    grid_value: $ => seq('[', nestedValues($), ']'),

    call_expression: $ => seq(alias($.identifier, $.function_name), $.arguments),

    arguments: $ => seq(token.immediate('('), nestedValues($), ')'),

    color_value: _ => /#[0-9a-fA-F]{3,8}/,

    hash_value: _ => token(prec(-1, seq('#', repeat1(nameCharacter)))),

    string_value: $ => choice(
      seq('\'', repeat(choice(alias(token.immediate(prec(1, /[^\\'\r\n\f]+/)), $.string_content), $.escape_sequence)), token.immediate('\'')),
      seq('"', repeat(choice(alias(token.immediate(prec(1, /[^\\"\r\n\f]+/)), $.string_content), $.escape_sequence)), token.immediate('"')),
    ),

    escape_sequence: _ => token.immediate(/\\([0-9a-fA-F]+[ \t\r\n\f]?|\r\n|[^0-9a-fA-F])/),

    integer_value: $ => seq(token(/[+-]?\d+/), optional($.unit)),

    float_value: $ => seq(token(/[+-]?\d*(\.\d+([eE][+-]?\d+)?|[eE][+-]?\d+)/), optional($.unit)),

    unit: _ => token.immediate(prec(1, /[a-zA-Z]+|%/)),

    url_value: _ => token(seq(/url\(\s*/i, repeat(choice(/[^\s"'()\\]/, escape)), /\s*\)/)),

    identifier: _ => token(seq(choice('--', seq(optional('-'), nameStart)), repeat(nameCharacter))),

    // A unicode-range such as `U+0025-00FF`, or a group of Tailwind CSS theme variables such as `--color-*`.
    plain_value: _ => token(choice(/u\+[0-9a-f?]+(-[0-9a-f]+)?/i, seq('--', repeat(nameCharacter), '*'))),

    _html_comment_marker: _ => token(choice('<!--', '-->')),
  },
});

function statements($) {
  return seq(
    repeat(choice(';', $._block_statement, seq($._statement, ';'))),
    optional($._statement),
  );
}

function nestedValues($) {
  return repeat(choice(',', ';', $._value, $.block_value, $.important));
}

function combinatorSelector($, combinator) {
  return prec.left(seq(optional($._selector), combinator, $._selector));
}

function atKeyword(name) {
  return alias(keyword(name), name);
}

function keyword(name) {
  return new RegExp(name, 'i');
}

function sep(separator, rule) {
  return optional(sep1(separator, rule));
}

function sep1(separator, rule) {
  return seq(rule, repeat(seq(separator, rule)));
}
