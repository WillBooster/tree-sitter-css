/**
 * @file CSS grammar for tree-sitter
 * @author Max Brunsfeld <maxbrunsfeld@gmail.com>
 * @author Amaan Qureshi <amaanq12@gmail.com>
 * @license MIT
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

const queryOpeningParenthesis = choice('(', token.immediate('('));
const selectorFunctionName = choice('has', 'not', 'is', 'where', 'host', 'host-context');
const valueSlash = token(prec(-2, '/'));
const openingBracket = token(prec(1, '['));
const gluedSlashPairs = token.immediate(/(?:\/\/)+/);
// Dynamic precedence sums over a subtree, and calls and URLs in a value add to it, so a rule list's custom
// declaration takes the largest penalty a production can carry (parse tables store it as int16) to lose to the
// rule_set its source also forms.
const rootDeclarationPenalty = -32_768;
const attributeMatchOperator = choice('=', '~=', '^=', '|=', '*=', '$=');
const cssEscape = /\\(?:[0-9a-fA-F]{1,6}(?:[ \t\n\f]|\r\n?)?|[^0-9a-fA-F\n\r\f])/;
const genericNameCharacter = choice(/[-\w\u0080-\u{10FFFF}]/u, cssEscape);
const genericName = repeat1(genericNameCharacter);

const nonAsciiNameStart = /[\u00B7\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u037D\u037F-\u1FFF\u200C\u200D\u203F\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{10FFFF}]/u;
const nameStart = choice(/[a-zA-Z_]/, nonAsciiNameStart);
// The non-ASCII code points that `nonAsciiNameStart` excludes, which CSS tokenizes as delimiters.
const nonAsciiDelimiter = /[\u0080-\u00B6\u00B8-\u00BF\u00D7\u00F7\u037E\u2000-\u200B\u200E-\u203E\u2041-\u206F\u2190-\u2BFF\u2FF0-\u3000\uE000-\uF8FF\uFDD0-\uFDEF\uFFFE\uFFFF]/u;
const nameContinue = choice(nameStart, /[0-9-]/);
const idNameStart = choice('--', seq(optional('-'), choice(nameStart, cssEscape)));
const idName = seq(idNameStart, repeat(choice(nameContinue, cssEscape)));

// A lone `@` token would be the only conflict-free `@` token, which drops at-keywords from the error-recovery lexer
// so that an at-rule after an error is swallowed; spanning the at-keyword name and losing to it keeps them there.
const valueAt = token(prec(-1, seq('@', optional(idName))));

const urlOpening = seq(/url/i, '(', /[ \t\n\r\f]*/);
const urlCharacter = choice(/[^\x01-\x20\x7F"'()\\]/, cssEscape);
const unquotedUrl = seq(urlOpening, repeat(urlCharacter), /[ \t\n\r\f]*/, ')');
const invalidUrlCharacter = /[\x01-\x08\x0B\x0E-\x1F\x7F(]|\\[\n\r\f]/;
const badUrl = token(prec(1, seq(
  urlOpening,
  choice(
    invalidUrlCharacter,
    seq(repeat1(urlCharacter), choice(invalidUrlCharacter, /["']/, /[ \t\n\r\f]+[^ \t\n\r\f)]/)),
  ),
  repeat(choice(/[^)\\]/, cssEscape, '\\')),
  ')',
)));

module.exports = grammar({
  name: 'css',

  extras: $ => [
    /\s/,
    $.comment,
    $.js_comment,
    $._html_comment_marker,
  ],

  externals: $ => [
    $._descendant_operator,
    $.__error_recovery,
    $._at_rule_slash,
    $._implicit_at_rule_end,
    $._raw_at_rule_url,
    $._value_dot,
    $._invalid_value_dot,
    $._value_ampersand,
    $._value_asterisk,
    $._layer_name_identifier,
    $._layer_name_prefix,
    $._import_supports_start,
    $._import_layer_start,
    $._invalid_import_supports,
    $._invalid_import_layer,
    $._hash_slash_tail,
    $._operator_gap,
    $._combinator_gap,
    $._binary_asterisk,
    $._declaration_continuation,
    $._declaration_operator_gap,
    $._value_call_start,
    $._value_unit_start,
    $._recovery_identifier,
    $._declaration_boundary,
    $._declaration_operand_gap,
    $._hash_tail_gap,
    $._value_number_end,
    $._declaration_terminator_gap,
    $._declaration_comma_gap,
    $._declaration_value_start,
    $._missing_declaration_value,
    $._keyframes_name,
    $._recovery_name,
    $._custom_property_block_start,
    $._custom_property_name,
    $.comment,
    $._unfinished_comment_boundary,
    $._integer,
    $.url_value,
    $._unfinished_selector_gap,
  ],

  inline: $ => [
    $._range_comparison,
    $._top_level_item,
    $._block_item,
    $._binary_combinator_gap,
  ],

  conflicts: $ => groupRuleConflicts($, [
    [$.namespace_selector, $._pseudo_operand],
    [$.adjacent_sibling_selector, $._pseudo_operand],
    [$.sibling_selector, $._pseudo_operand],
    [$.child_selector, $._pseudo_operand],
    [$.universal_selector, $._pseudo_operand],
    [$.pseudo_class_arguments, $._pseudo_operand],
    [$._selector, $.pseudo_class_arguments, $._pseudo_operand],
    [$._selector, $.pseudo_class_arguments],
    [$._selector, $._pseudo_operand],
    [$._nth_functional_notation],
    [$.child_selector],
    [$.sibling_selector],
    [$.adjacent_sibling_selector],
    [$._attribute_match, $._value],
    [$.selectors, $.child_selector, $.descendant_selector, $.sibling_selector, $.adjacent_sibling_selector],
    [$.child_selector, $.descendant_selector, $.sibling_selector, $.adjacent_sibling_selector, $.pseudo_class_with_selector_arguments],
    [$.at_rule_bracketed, $._selector, $.attribute_selector],
    [$._selector, $.attribute_selector, $._query_identifier],
    [$._at_rule_component, $._selector, $.attribute_selector],
    [$._selector, $.attribute_selector],
    [$.selectors],
    [$.pseudo_class_selector],
    [$.pseudo_element_selector],
    [$.selectors, $.pseudo_class_selector],
    [$.selectors, $.child_selector],
    [$.selectors, $.sibling_selector],
    [$.selectors, $.adjacent_sibling_selector],
    [$.selectors, $.namespace_selector],
    [$.selectors, $.attribute_selector],
    [$.at_rule_delimiter, $.pseudo_class_selector],
    [$._at_rule_component, $._selector],
    [$._selector, $._query_identifier],
    [$.attribute_selector, $._query_identifier],
    [$._at_rule_component, $.attribute_selector],
    [$.at_rule_bracketed, $._selector],
    [$.at_rule_bracketed, $.attribute_selector],
    [$._at_rule_component, $.child_selector],
    [$._at_rule_component, $.sibling_selector],
    [$._at_rule_component, $.adjacent_sibling_selector],
    [$._at_rule_component, $.namespace_selector],
    [$.scope_statement, $.at_rule],
    [$.scope_statement, $._scope_selector_group],
    [$._scope_generic_parenthesized, $.at_rule_parenthesized],
    [$._scope_fallback_component, $._selector],
    [$._scope_fallback_component, $.at_rule_parenthesized],
    [$._container_function_arguments, $._style_parenthesized_query],
    [$.at_rule_parenthesized, $._container_function_arguments, $._style_parenthesized_query],
    [$._container_feature_query, $.style_feature],
    [$._at_rule_component, $.general_enclosed_query, $._style_range_operand, $._style_unary_query],
    [$._container_feature_query, $.style_feature, $._style_range_value],
    [$._container_in_parens, $._style_in_parens],
    [$._container_in_parens, $._style_range_operand, $._style_in_parens],
    [$._at_rule_component, $._container_in_parens, $._style_range_operand],
    [$._at_rule_component, $.general_enclosed_query, $._container_unary_query, $._style_range_operand, $._style_unary_query],
    [$._at_rule_component, $._container_unary_query, $._style_range_operand, $._style_unary_query],
    [$._at_rule_component, $.general_enclosed_query, $.style_query, $._style_range_operand],
    [$._container_function_arguments, $.style_query],
    [$.at_rule_parenthesized, $._container_function_arguments, $.style_query],
    [$._at_rule_component, $.general_enclosed_query, $.style_query],
    [$.container_statement, $._at_rule_component, $.general_enclosed_query, $.style_query],
    [$.at_rule_parenthesized, $._container_function_arguments],
    [$.general_enclosed_query, $._style_range_operand],
    [$.general_enclosed_query, $._at_rule_component],
    [$.general_enclosed_query, $._at_rule_component, $._style_range_operand],
    [$._at_rule_value, $._style_range_operand],
    [$._style_range_operand, $._query_identifier],
    [$._at_rule_component, $._style_range_operand],
    [$._style_in_parens, $._style_range_operand],
    [$._at_rule_nested_component, $._style_range_operand],
    [$.container_statement, $._at_rule_component],
    [$.layer_statement, $.at_rule],
    [$.layer_name, $._root_at_rule],
    [$.container_statement, $._style_range_value],
    [$._container_feature_query, $._style_range_value],
    [$.style_feature, $._style_range_value],
    [$._container_in_parens, $._at_rule_component],
    [$._style_unary_query, $._at_rule_component, $._style_range_operand],
    [$._container_unary_query, $.general_enclosed_query, $._at_rule_component],
    [$._container_unary_query, $._at_rule_component],
    [$._style_parenthesized_query, $.at_rule_parenthesized],
    [$.range_query, $._range_start_value],
    [$._selector, $._missing_declaration, $.declaration],
    [$._selector, $._missing_declaration, $.declaration, $.last_declaration],
    [$._selector, $._missing_declaration, $._root_declaration],
    [$._selector, $._missing_declaration, $._root_declaration, $._root_last_declaration],
    [$._selector, $._root_declaration],
    [$._selector, $._root_declaration, $._root_last_declaration],
  ]),

  rules: {
    stylesheet: $ => seq(
      repeat(choice(';', $._top_level_item)),
      optional(alias($._root_last_declaration, $.declaration)),
    ),

    _html_comment_marker: _ => token(choice('<!--', '-->')),

    _top_level_item: $ => choice(
      alias($._root_declaration, $.declaration),
      alias($._missing_declaration, $.declaration),
      $.rule_set,
      $.import_statement,
      alias($._root_media_statement, $.media_statement),
      $.charset_statement,
      $.namespace_statement,
      $.keyframes_statement,
      alias($._root_supports_statement, $.supports_statement),
      alias($._root_container_statement, $.container_statement),
      alias($._root_scope_statement, $.scope_statement),
      alias($._root_layer_statement, $.layer_statement),
      alias($._root_at_rule, $.at_rule),
      alias($._function_at_rule, $.at_rule),
    ),

    _at_rule_end: $ => choice(';', $._implicit_at_rule_end),

    import_statement: $ => seq(
      '@import',
      choice($.string_value, $.url_value, alias($._import_url, $.call_expression), alias($._import_src, $.call_expression)),
      optional($.import_layer),
      choice(
        seq(optional($.import_supports), sep(',', $._media_query), $._at_rule_end),
        seq(optional($.import_supports), $._import_option_call, repeat1($._import_option), $._at_rule_end),
        seq(choice($._invalid_import_layer, $._invalid_import_supports), ';'),
      ),
    ),

    // Tailwind CSS writes import options such as `prefix(tw) source(none)` side by side, which no media query allows.
    _import_option: $ => choice($._import_option_call, alias(featureIdentifier($), $.keyword_query)),

    _import_option_call: $ => alias($._query_call_expression, $.call_expression),

    import_layer: $ => choice(
      alias($._import_layer_keyword, 'layer'),
      seq(alias($._import_layer_start, 'layer('), $.layer_name, ')'),
    ),

    _import_layer_keyword: _ => cssKeyword('layer'),

    layer_name: $ => seq(
      repeat(seq(alias($._layer_name_prefix, $.identifier), '.')),
      alias($._layer_name_identifier, $.identifier),
    ),

    // Mirrors the generic at-rule components with own nodes, so that callers can tell support conditions from generic
    // at-rule preludes. A body that starts with a name and `:` is a declaration; groups in condition position may hold
    // declarations, while groups in a declaration value or after a value hold plain components.
    import_supports: $ => seq(
      alias($._import_supports_start, 'supports('),
      choice($.import_supports_declaration, repeat1($._import_supports_condition_component)),
      ')',
    ),

    import_supports_declaration: $ => prec(1, seq(
      field('name', choice(
        alias($._at_rule_value, $.at_rule_value),
        alias(choice($._style_keyword, $._query_not, $._query_and, $._query_or), $.at_rule_value),
      )),
      alias(':', $.at_rule_delimiter),
      repeat($._import_supports_value_nested_component),
    )),

    _import_supports_condition_component: $ => choice(
      $._import_supports_leaf,
      $._import_supports_function,
      alias($._import_supports_condition_group, $.import_supports_group),
      alias($._import_supports_bracketed, $.at_rule_bracketed),
      alias($._import_supports_braced, $.at_rule_braced),
    ),

    _import_supports_condition_group: $ => seq(
      queryOpeningParenthesis,
      optional(choice(
        $.import_supports_declaration,
        repeat1(choice($._import_supports_condition_component, alias(';', $.at_rule_delimiter))),
      )),
      ')',
    ),

    // A group after a value, such as the arguments of `selector(a:hover)`, holds plain components, not a declaration.
    _import_supports_function: $ => prec(1, seq(
      choice(
        alias($._at_rule_value, $.at_rule_value),
        alias(choice($._style_keyword, $._at_rule_slash), $.at_rule_value),
        $.at_rule_url,
        $.string_value,
      ),
      alias($._import_supports_value_group, $.import_supports_group),
    )),

    _import_supports_leaf: $ => choice(
      alias($._at_rule_value, $.at_rule_value),
      alias($._style_keyword, $.at_rule_value),
      alias($._query_not, 'not'),
      alias($._query_and, 'and'),
      alias($._query_or, 'or'),
      alias($._at_rule_slash, $.at_rule_value),
      $.at_rule_url,
      $.string_value,
      $.at_rule_delimiter,
    ),

    _import_supports_value_nested_component: $ => choice(
      $._import_supports_leaf,
      alias($._import_supports_value_group, $.import_supports_group),
      alias($._import_supports_bracketed, $.at_rule_bracketed),
      alias($._import_supports_braced, $.at_rule_braced),
      alias(';', $.at_rule_delimiter),
    ),

    _import_supports_value_group: $ => seq(queryOpeningParenthesis, repeat($._import_supports_value_nested_component), ')'),

    _import_supports_bracketed: $ => seq('[', repeat($._import_supports_value_nested_component), ']'),

    _import_supports_braced: $ => seq('{', repeat($._import_supports_value_nested_component), '}'),

    _import_src: $ => seq(
      alias(cssKeyword('src'), $.function_name),
      alias($._import_src_arguments, $.arguments),
    ),

    _import_src_arguments: $ => seq(
      token.immediate('('),
      choice($.string_value, alias($._import_url_modifier, $.call_expression)),
      importUrlModifiers($),
      ')',
    ),

    _import_url: $ => seq(
      alias(cssKeyword('url'), $.function_name),
      alias($._import_url_arguments, $.arguments),
    ),

    _import_url_arguments: $ => seq(
      token.immediate('('),
      choice(
        seq(
          $.string_value,
          importUrlModifiers($),
        ),
        alias(token(repeat1(choice(/[^\x01-\x20\x7F"'()\\]/, cssEscape))), $.plain_value),
      ),
      ')',
    ),

    _import_url_modifier: $ => seq(
      alias(choice($.identifier, $._escaped_identifier), $.function_name),
      $.arguments,
    ),

    ...groupStatements('media_statement', ($, body) => seq(
      '@media',
      sep1(',', $._media_query),
      body,
    )),

    charset_statement: $ => seq(
      '@charset',
      $._value,
      ';',
    ),

    namespace_statement: $ => seq(
      '@namespace',
      optional(alias(valueIdentifier($), $.namespace_name)),
      choice($.string_value, $.call_expression, $.url_value),
      $._at_rule_end,
    ),

    keyframes_statement: $ => seq(
      choice(
        alias(cssKeyword('@keyframes'), '@keyframes'),
        alias(choice(
          cssKeyword('@-webkit-keyframes'),
          /@[-a-z]+keyframes/i,
        ), $.at_keyword),
      ),
      alias($._keyframes_name, $.keyframes_name),
      $.keyframe_block_list,
    ),

    keyframe_block_list: $ => seq(
      '{',
      repeat($.keyframe_block),
      '}',
    ),

    keyframe_block: $ => seq(
      sep1(',', choice($.from, $.to, $.integer_value, $.float_value, $._recovery_identifier)),
      $.block,
    ),

    from: _ => cssKeyword('from'),
    to: _ => cssKeyword('to'),

    ...groupStatements('supports_statement', ($, body) => seq(
      '@supports',
      $._query,
      body,
    )),

    _container_keyword: _ => cssKeyword('@container'),

    _style_keyword: _ => cssKeyword('style'),

    _query_and: _ => cssKeyword('and'),

    _query_or: _ => cssKeyword('or'),

    _query_not: _ => cssKeyword('not'),

    ...groupStatements('container_statement', ($, body) => prec.dynamic(1, seq(
      alias($._container_keyword, '@container'),
      sep1(',', choice(
        seq(alias(choice($._query_identifier, $._style_keyword), $.container_name), optional($._container_query)),
        $._container_query,
      )),
      body,
    ))),

    _layer_keyword: _ => cssKeyword('@layer'),

    ...groupStatements('layer_statement', ($, body) => prec.dynamic(1, seq(
      alias($._layer_keyword, '@layer'),
      choice(
        seq(sep1(',', $.layer_name), layerOrScopeTail($, 3, ';')),
        seq(optional($.layer_name), prec.dynamic(3, body)),
      ),
    ))),

    _scope_keyword: _ => cssKeyword('@scope'),

    _scope_to: _ => cssKeyword('to'),

    ...groupStatements('scope_statement', ($, body) => prec.dynamic(1, seq(
      alias($._scope_keyword, '@scope'),
      optional(seq(queryOpeningParenthesis, optional($._descendant_combinator), field('start', $.selectors), optional($._descendant_combinator), ')')),
      optional(seq(alias($._scope_to, 'to'), queryOpeningParenthesis, optional($._descendant_combinator), field('end', $.selectors), optional($._descendant_combinator), ')')),
      layerOrScopeTail($, 3, choice(';', body)),
    ))),

    _function_at_rule: $ => seq(
      alias($._function_keyword, $.at_keyword),
      repeat($._at_rule_component),
      choice($._at_rule_end, $.block),
    ),

    _function_keyword: _ => cssKeyword('@function'),

    ...groupStatements('at_rule', ($, body) => choice(
      seq(choice($.at_keyword, alias($._container_keyword, $.at_keyword)), repeat($._at_rule_component), choice($._at_rule_end, body)),
      // The layer-name tokens that layer_statement scans after `@layer` keep an invalid layer prelude a generic at-rule.
      seq(
        alias($._layer_keyword, $.at_keyword),
        repeat(choice($._at_rule_component, aliasAtRuleValue($, choice($._layer_name_identifier, $._layer_name_prefix, '.')))),
        layerOrScopeTail($, 2, choice(';', body)),
      ),
      seq(
        alias($._scope_keyword, $.at_keyword),
        repeat(choice(
          $._at_rule_component,
          aliasAtRuleValue($, $.identifier),
          aliasAtRuleValue($, $._scope_to),
          alias($._scope_selector_group, $.at_rule_parenthesized),
          alias($._scope_generic_parenthesized, $.at_rule_parenthesized),
        )),
        layerOrScopeTail($, 2, choice(';', body)),
      ),
    )),

    _scope_selector_group: $ => seq(
      queryOpeningParenthesis,
      optional($._descendant_combinator),
      $.selectors,
      repeat(seq(optional($._descendant_combinator), $._scope_fallback_component)),
      optional($._descendant_combinator),
      ')',
    ),

    _scope_generic_parenthesized: $ => seq(
      queryOpeningParenthesis,
      repeat(seq(optional($._descendant_combinator), $._scope_fallback_component)),
      optional($._descendant_combinator),
      ')',
    ),

    _scope_fallback_component: $ => choice(
      $._at_rule_nested_component,
      aliasAtRuleValue($, $.identifier),
      aliasAtRuleValue($, selectorFunctionName),
      alias($._scope_generic_parenthesized, $.at_rule_parenthesized),
    ),

    _at_rule_component: $ => atRuleComponent($, $.at_rule_url, $.at_rule_parenthesized, $.at_rule_bracketed),

    _at_rule_nested_component: $ => choice(
      $._at_rule_component,
      $._invalid_url,
      $._invalid_comment,
      $.at_rule_braced,
      alias(';', $.at_rule_delimiter),
    ),

    at_rule_delimiter: _ => choice(',', ':'),

    at_rule_parenthesized: $ => seq(queryOpeningParenthesis, repeat($._at_rule_nested_component), ')'),

    at_rule_bracketed: $ => seq(
      openingBracket,
      repeat(seq(optional($._descendant_combinator), choice(
        $._at_rule_nested_component,
        aliasAtRuleValue($, choice($.identifier, $._escaped_identifier)),
        aliasAtRuleValue($, attributeMatchOperator),
      ))),
      optional($._descendant_combinator),
      ']',
    ),

    at_rule_braced: $ => seq('{', repeat($._at_rule_nested_component), '}'),

    _custom_property_component: _ => token(seq(
      /(?:-|\\(?:-|0{0,4}2[dD](?:[ \t\n\f]|\r\n?)?))/,
      choice(
        seq(/(?:-|\\-|\\0{4}2[dD](?:[ \t\n\f]|\r\n?)?|\\0{0,3}2[dD](?:[ \t\n\f]|\r\n?))/, repeat1(choice(nameContinue, cssEscape))),
        seq(/\\0{0,3}2[dD]/, choice(/[-g-zG-Z_]/, nonAsciiNameStart, cssEscape), repeat(choice(nameContinue, cssEscape))),
      ),
    )),

    at_rule_value: $ => seq($._at_rule_value, optional(gluedSlashPairs)),

    _at_rule_value: $ => choice(
      $._style_range_value,
      /[<>=]/,
    ),

    at_rule_url: $ => choice($._raw_at_rule_url, token(prec(2, unquotedUrl))),

    _custom_block_component: $ => choice(
      atRuleComponent($, $.url_value,
        alias($._custom_block_parenthesized, $.at_rule_parenthesized),
        alias($._custom_block_bracketed, $.at_rule_bracketed),
        true),
      alias($._custom_slash, $.at_rule_value),
      $._invalid_url,
      $._invalid_comment,
      alias($._custom_value_braced, $.at_rule_braced),
      alias(';', $.at_rule_delimiter),
    ),

    _custom_value_braced: $ => seq('{', repeat($._custom_block_component), '}'),

    _custom_block_parenthesized: $ => seq(queryOpeningParenthesis, repeat($._custom_block_component), ')'),

    _custom_block_bracketed: $ => seq(openingBracket, repeat($._custom_block_component), ']'),

    rule_set: $ => seq(
      $.selectors,
      optional($._descendant_combinator),
      $.block,
    ),

    selectors: $ => seq(
      $._selector,
      repeat(seq(optional($._descendant_combinator), ',', selectorOperand($))),
    ),

    block: $ => seq(
      '{',
      repeat(choice(';', $._block_item)),
      optional(alias($.last_declaration, $.declaration)),
      '}',
    ),

    _group_rule_block: $ => seq(
      '{',
      repeat(choice(';', $._top_level_item)),
      optional(alias($._root_last_declaration, $.declaration)),
      '}',
    ),

    _block_item: $ => choice(
      $.declaration,
      alias($._missing_declaration, $.declaration),
      $.rule_set,
      $.import_statement,
      $.media_statement,
      $.charset_statement,
      $.namespace_statement,
      $.keyframes_statement,
      $.supports_statement,
      $.container_statement,
      $.scope_statement,
      $.layer_statement,
      $.at_rule,
      alias($._function_at_rule, $.at_rule),
    ),

    _selector: $ => choice(
      $.universal_selector,
      alias(selectorIdentifier($), $.tag_name),
      $.class_selector,
      $.nesting_selector,
      $.pseudo_class_selector,
      $.pseudo_element_selector,
      $.id_selector,
      $.attribute_selector,
      $.string_value,
      $.child_selector,
      $.descendant_selector,
      $.sibling_selector,
      $.adjacent_sibling_selector,
      $.namespace_selector,
    ),

    nesting_selector: $ => prec(1, seq(optional($._selector), choice('&', alias($._value_ampersand, '&')))),

    universal_selector: $ => choice('*', alias($._value_asterisk, '*'), alias($._binary_asterisk, '*')),

    class_selector: $ => prec(1, seq(
      optional($._selector),
      choice('.', alias($._value_dot, '.')),
      $.class_name,
    )),

    pseudo_class_selector: $ => seq(
      optional($._selector),
      ':',
      choice(
        seq(
          alias(
            selectorFunctionName,
            $.class_name,
          ),
          alias($.pseudo_class_with_selector_arguments, $.arguments),
        ),

        $._nth_child_pseudo_class_selector,

        seq(
          $.class_name,
          optional(alias($.pseudo_class_arguments, $.arguments)),
        ),

        alias('host', $.class_name),
      ),
    ),

    _nth_child_pseudo_class_selector: $ => seq(
      alias(
        choice('nth-child', 'nth-last-child'),
        $.class_name,
      ),
      alias($.pseudo_class_nth_child_arguments, $.arguments),
    ),

    pseudo_element_selector: $ => seq(
      optional($._selector),
      '::',
      alias(selectorIdentifier($), $.tag_name),
      optional(alias($.pseudo_element_arguments, $.arguments)),
    ),

    id_selector: $ => seq(
      optional($._selector),
      alias(token(seq('#', idName)), $.id_name),
    ),

    attribute_selector: $ => seq(
      optional($._selector),
      openingBracket,
      optional($._descendant_combinator),
      alias(choice(selectorIdentifier($), $.namespace_selector), $.attribute_name),
      optional(seq(
        $._attribute_match,
        optional(seq(optional($._descendant_combinator), $.attribute_flag)),
      )),
      optional($._descendant_combinator),
      ']',
    ),

    _attribute_match: $ => seq(
      optional($._descendant_combinator),
      attributeMatchOperator,
      choice($._value, alias(selectorIdentifier($), $.plain_value)),
    ),

    attribute_flag: _ => /[iIsS]/,

    child_selector: $ => choice(
      prec.left(seq($._selector, optional($._binary_combinator_gap), '>', selectorOperand($))),
      prec.left(seq('>', optional($._descendant_combinator), selectorOperand($), optional($._descendant_combinator))),
    ),

    _binary_combinator_gap: $ => choice($._descendant_combinator, $._combinator_gap),

    descendant_selector: $ => prec.left(seq(
      $._selector,
      choice(
        seq($._descendant_combinator, $._selector),
        seq($._unfinished_selector_gap, selectorOperand($)),
      ),
    )),

    sibling_selector: $ => choice(
      prec.left(seq($._selector, optional($._binary_combinator_gap), '~', selectorOperand($))),
      prec.left(seq('~', optional($._descendant_combinator), selectorOperand($), optional($._descendant_combinator))),
    ),

    adjacent_sibling_selector: $ => choice(
      prec.left(seq($._selector, optional($._binary_combinator_gap), '+', selectorOperand($))),
      prec.left(seq('+', optional($._descendant_combinator), selectorOperand($), optional($._descendant_combinator))),
    ),

    namespace_selector: $ => prec.left(seq(optional($._selector), '|', selectorOperand($))),

    pseudo_class_arguments: $ => seq(
      token.immediate('('),
      optional($._descendant_combinator),
      optional(sep1(',', pseudoArgument($))),
      ')',
    ),

    pseudo_class_with_selector_arguments: $ => prec.dynamic(2, seq(
      token.immediate('('),
      optional($._descendant_combinator),
      optional(seq(
        sep1(seq(optional($._descendant_combinator), ','), $._selector),
        optional($._descendant_combinator),
      )),
      ')',
    )),

    pseudo_class_nth_child_arguments: $ => prec(-1, seq(
      token.immediate('('),
      optional($._descendant_combinator),
      choice(
        alias(cssKeyword('even'), $.plain_value),
        alias(cssKeyword('odd'), $.plain_value),
        $.integer_value,
        alias($._nth_functional_notation, $.plain_value),
      ),
      optional(
        seq(
          optional($._descendant_combinator),
          alias(cssKeyword('of'), 'of'),
          optional($._descendant_combinator),
          sep1(seq(optional($._descendant_combinator), ','), $._selector),
        ),
      ),
      optional($._descendant_combinator),
      ')',
    )),

    // The standalone `#`, `:` and delimiter values of `_value` stay operands: as in declarations, they keep these
    // single-character tokens from becoming conflict-free in the generator's error-recovery analysis, which would drop
    // `#id`, `::` and custom-property names from the tokens error recovery can resume at.
    _pseudo_operand: $ => choice(
      pseudoValue($),
      pseudoEscapedValue($),
      '#',
      prec.dynamic(-1, alias(choice($._value_dot, $._value_ampersand, $._value_asterisk, '=', '?', valueAt, '|', '^', '$', '~', '<', '>', '+', valueSlash, '`', token(prec(-1, nonAsciiDelimiter))), $.plain_value)),
      alias(token(prec(-1, ':')), $.plain_value),
    ),

    _pseudo_binary_expression: $ => prec.left(3, seq(
      choice($._pseudo_operand, alias($._pseudo_binary_expression, $.binary_expression)),
      optional(choice($._operator_gap, $._combinator_gap)),
      choice('+', '-', '*', alias($._value_asterisk, '*'), alias($._binary_asterisk, '*'), valueSlash),
      optional($._descendant_combinator),
      $._pseudo_operand,
    )),


    _nth_functional_notation: $ => choice(
      /[+-]?\d*n[\t\n\f\r ]*[+-][\t\n\f\r ]*\d+/i,
      seq(/[+-]?\d*n/i, optional(seq(
        optional($._descendant_combinator),
        choice(/[+-]\d+/, seq(choice('+', '-'), optional($._descendant_combinator), /\d+/)),
      ))),
    ),

    pseudo_element_arguments: $ => seq(
      token.immediate('('),
      optional($._descendant_combinator),
      optional(sep1(',', pseudoArgument($))),
      ')',
    ),

    _descendant_combinator: $ => choice($._descendant_operator, $._operator_gap),

    _missing_declaration: $ => seq(
      alias(propertyIdentifier($), $.property_name),
      optional($._descendant_combinator),
      ':',
      $._declaration_value_start,
      choice($._declaration_continuation, $._declaration_boundary),
      alias($._missing_declaration_value, $.plain_value),
    ),

    declaration: $ => terminatedDeclaration($),

    last_declaration: $ => prec.dynamic(1, declarationValue($, true)),

    _root_declaration: $ => terminatedDeclaration($, true),

    _root_last_declaration: $ => prec.dynamic(1, declarationValue($, true, true)),

    _star_property_name: _ => token(seq('*', choice('--', seq(optional('-'), nameStart)), repeat(nameContinue))),

    _escaped_identifier: _ => escapedIdentifier(optional(choice(
      '-',
      seq('--', repeat(nameContinue)),
      seq(optional('-'), nameStart, repeat(nameContinue)),
    ))),

    important: _ => token(seq(
      '!',
      repeat(choice(/[ \t\n\r\f]+/, blockComment())),
      /important/i,
    )),

    _query: $ => choice(
      alias(featureIdentifier($), $.keyword_query),
      $.feature_query,
      $.binary_query,
      $.unary_query,
      $.selector_query,
      $.parenthesized_query,
    ),

    feature_query: $ => seq(
      '(',
      alias(featureIdentifier($), $.feature_name),
      ':',
      repeat1($._value),
      ')',
    ),

    _media_query: $ => choice(
      alias(choice(featureIdentifier($), $._escaped_identifier), $.keyword_query),
      $.feature_query,
      $.range_query,
      alias($._media_binary_query, $.binary_query),
      alias($._media_unary_query, $.unary_query),
      $.selector_query,
      alias($._media_parenthesized_query, $.parenthesized_query),
      alias($._query_call_expression, $.call_expression),
    ),

    _media_binary_query: $ => prec.left(seq($._media_query, choice('and', 'or'), $._media_query)),

    _media_unary_query: $ => prec(1, seq(choice('not', 'only'), $._media_query)),

    _media_parenthesized_query: $ => seq('(', $._media_query, ')'),

    range_query: $ => seq(
      '(',
      choice(
        prec.dynamic(1, seq(alias(choice(featureIdentifier($), $._escaped_identifier), $.feature_name), $._range_comparison, $._range_value)),
        seq($._range_start_value, $._range_comparison, alias(choice(featureIdentifier($), $._escaped_identifier), $.feature_name)),
        seq($._range_start_value, choice('<', '<='), alias(choice(featureIdentifier($), $._escaped_identifier), $.feature_name), choice('<', '<='), $._range_value),
        seq($._range_start_value, choice('>', '>='), alias(choice(featureIdentifier($), $._escaped_identifier), $.feature_name), choice('>', '>='), $._range_value),
      ),
      ')',
    ),

    _range_comparison: _ => choice('<', '<=', '>', '>=', '='),

    _range_start_value: $ => choice(
      $.integer_value,
      $.float_value,
      alias(choice(featureIdentifier($), $._escaped_identifier), $.plain_value),
      $.ratio_value,
      alias($._query_call_expression, $.call_expression),
    ),

    _query_call_expression: $ => seq(alias(featureIdentifier($), $.function_name), $.arguments),

    _range_value: $ => choice(
      $.integer_value,
      $.float_value,
      alias(choice(valueIdentifier($), $._escaped_identifier), $.plain_value),
      $.ratio_value,
      $.call_expression,
    ),

    ratio_value: $ => seq(
      choice(alias($._integer, $.integer_value), alias($._float, $.float_value)),
      valueSlash,
      choice(alias($._integer, $.integer_value), alias($._float, $.float_value)),
    ),

    parenthesized_query: $ => seq(
      '(',
      $._query,
      ')',
    ),

    binary_query: $ => prec.left(seq(
      $._query,
      choice('and', 'or'),
      $._query,
    )),

    unary_query: $ => prec(1, seq(
      choice('not', 'only'),
      $._query,
    )),

    selector_query: $ => seq(
      'selector',
      '(',
      $._selector,
      optional($._descendant_combinator),
      ')',
    ),

    _container_query: $ => choice(
      $._container_in_parens,
      alias($._container_and_query, $.binary_query),
      alias($._container_or_query, $.binary_query),
      alias($._container_unary_query, $.unary_query),
    ),

    _container_in_parens: $ => choice(
      alias($._container_feature_query, $.feature_query),
      $.style_query,
      $.at_rule_parenthesized,
      $.general_enclosed_query,
      alias($._container_parenthesized_query, $.parenthesized_query),
    ),

    _container_feature_query: $ => prec.dynamic(1, seq(
      queryOpeningParenthesis, alias($._query_identifier, $.feature_name), ':',
      repeat($._at_rule_nested_component), ')',
    )),

    general_enclosed_query: $ => prec.dynamic(2, seq(
      choice($.at_rule_value, aliasAtRuleValue($, queryKeyword($))),
      alias($._container_function_arguments, $.at_rule_parenthesized),
    )),

    _container_function_arguments: $ => seq(
      token.immediate('('), repeat($._at_rule_nested_component), ')',
    ),

    _container_and_query: $ => prec.left(seq(
      choice($._container_in_parens, alias($._container_and_query, $.binary_query)),
      alias($._query_and, 'and'),
      $._container_in_parens,
    )),

    _container_or_query: $ => prec.left(seq(
      choice($._container_in_parens, alias($._container_or_query, $.binary_query)),
      alias($._query_or, 'or'),
      $._container_in_parens,
    )),

    _container_unary_query: $ => seq(alias($._query_not, 'not'), $._container_in_parens),

    _container_parenthesized_query: $ => seq(queryOpeningParenthesis, $._container_query, ')'),

    style_query: $ => prec.dynamic(3, seq(
      alias($._style_keyword, 'style'), token.immediate('('),
      choice($._style_condition, repeat($._at_rule_nested_component)),
      ')',
    )),

    _style_condition: $ => choice(
      $.style_feature,
      $._style_in_parens,
      alias($._style_and_query, $.binary_query),
      alias($._style_or_query, $.binary_query),
      alias($._style_unary_query, $.unary_query),
    ),

    style_feature: $ => prec.dynamic(1, choice(
      seq(
        alias($._query_identifier, $.feature_name),
        optional(seq(':', repeat($._at_rule_nested_component))),
      ),
      seq($._style_range_operand, choice('<', '<=', '>', '>=', '='), $._style_range_operand),
      seq($._style_range_operand, choice('<', '<='), $._style_range_operand, choice('<', '<='), $._style_range_operand),
      seq($._style_range_operand, choice('>', '>='), $._style_range_operand, choice('>', '>='), $._style_range_operand),
    )),

    _style_range_operand: $ => choice(
      prec.dynamic(1, alias($._custom_property_component, $.feature_name)),
      repeat1(choice(
        aliasAtRuleValue($, $._style_range_value),
        aliasAtRuleValue($, queryKeyword($)),
        $.at_rule_url,
        $.string_value,
        $.general_enclosed_query,
        $.at_rule_parenthesized,
        $.at_rule_bracketed,
        $.at_rule_braced,
        $.at_rule_delimiter,
        alias($._at_rule_slash, $.at_rule_value),
      )),
    ),

    identifier: _ => token(seq(choice('--', seq(optional('-'), nameStart)), repeat(nameContinue))),

    _query_identifier: $ => choice($._custom_property_component, token(seq(
      choice(seq(optional('-'), choice(/[_a-zA-Z\u0080-\u{10FFFF}]/u, cssEscape)), '--'),
      repeat(genericNameCharacter),
    ))),

    _style_range_value: $ => choice($._query_identifier, token(choice(
      seq(optional(/[#@]/), genericName),
      seq(/[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/, optional(choice(genericName, '%'))),
      /[^\s(){}\[\];,:"'\\/<>=]/,
    ))),

    _style_parenthesized_query: $ => seq(queryOpeningParenthesis, choice($._style_condition, repeat($._at_rule_nested_component)), ')'),

    _style_in_parens: $ => choice(
      alias($._style_parenthesized_query, $.parenthesized_query),
      $.general_enclosed_query,
    ),

    _style_and_query: $ => prec.left(seq(
      choice($._style_in_parens, alias($._style_and_query, $.binary_query)),
      alias($._query_and, 'and'),
      $._style_in_parens,
    )),

    _style_or_query: $ => prec.left(seq(
      choice($._style_in_parens, alias($._style_or_query, $.binary_query)),
      alias($._query_or, 'or'),
      $._style_in_parens,
    )),

    _style_unary_query: $ => seq(alias($._query_not, 'not'), $._style_in_parens),

    _value: $ => value($, $.binary_expression),

    _declaration_value: $ => value($, alias($._declaration_binary_expression, $.binary_expression), true),

    _declaration_binary_expression: $ => declarationBinaryExpression($, $._declaration_value),

    _custom_declaration_value: $ => value($, alias($._custom_declaration_binary_expression, $.binary_expression), true, true),

    _custom_declaration_binary_expression: $ => declarationBinaryExpression($, $._custom_declaration_value),

    _custom_nested_value: $ => value($, alias($._custom_nested_binary_expression, $.binary_expression), false, true),

    _custom_nested_binary_expression: $ => choice(
      prec.left(2, seq($._custom_nested_value, arithmeticOperator($), $._custom_nested_value)),
      prec.left(1, seq($._custom_nested_value, arithmeticOperator($))),
    ),

    _custom_parenthesized_value: $ => seq('(', customNestedValues($), ')'),

    _custom_grid_value: $ => seq('[', customNestedValues($), ']'),

    _custom_arguments: $ => seq(token.immediate('('), customNestedValues($), ')'),

    _custom_call_expression: $ => seq(
      alias(valueIdentifier($), $.function_name),
      alias($._custom_arguments, $.arguments),
    ),

    _custom_declaration_call_expression: $ => prec.dynamic(4, seq(
      alias(valueIdentifier($), $.function_name),
      optional($._value_call_start),
      alias($._custom_arguments, $.arguments),
    )),

    parenthesized_value: $ => seq(
      '(',
      valueSequence($),
      ')',
    ),

    color_value: _ => token(seq('#', choice(/[0-9a-fA-F]{3,4}/, /[0-9a-fA-F]{6}/, /[0-9a-fA-F]{8}/))),

    hash_value: _ => token(seq('#', repeat1(choice(nameContinue, cssEscape)))),

    string_value: $ => choice(
      seq(
        '\'',
        repeat(choice(
          alias(token.immediate(prec(1, /[^\\'\n\r\f]+/)), $.string_content),
          $.escape_sequence,
          alias($._string_continuation, $.escape_sequence),
        )),
        token.immediate('\''),
      ),
      seq(
        '"',
        repeat(choice(
          alias(token.immediate(prec(1, /[^\\"\n\r\f]+/)), $.string_content),
          $.escape_sequence,
          alias($._string_continuation, $.escape_sequence),
        )),
        token.immediate('"'),
      ),
    ),

    _string_continuation: _ => token.immediate(seq('\\', /\r\n?|[\n\f]/)),

    escape_sequence: _ => token.immediate(cssEscape),

    integer_value: $ => seq($._integer, optional(valueUnit($))),

    _declaration_integer_value: $ => seq($._integer, choice(
      seq($._value_unit_start, $.unit),
      $._value_number_end,
    )),

    float_value: $ => seq($._float, optional(valueUnit($))),

    _declaration_float_value: $ => seq($._float, choice(
      seq($._value_unit_start, $.unit),
      $._value_number_end,
    )),

    _integer: _ => token(seq(
      optional(choice('+', '-')),
      /\d+/,
    )),

    _float: _ => token(seq(
      optional(choice('+', '-')),
      /\d*/,
      choice(
        seq('.', /\d+/),
        seq(/[eE]/, optional(choice('+', '-')), /\d+/),
        seq('.', /\d+/, /[eE]/, optional(choice('+', '-')), /\d+/),
      ),
    )),

    unit: _ => token.immediate(choice(/[a-zA-Z]+/, '%')),

    grid_value: $ => seq(
      '[',
      valueSequence($),
      ']',
    ),

    _invalid_url: $ => seq(badUrl, $.__error_recovery),

    _invalid_comment: $ => seq(token(seq('/*', /[^*]*(\*+[^/*][^*]*)*\**/)), $.__error_recovery),

    call_expression: $ => seq(alias(valueIdentifier($), $.function_name), $.arguments),

    _declaration_call_expression: $ => prec.dynamic(4, seq(
      alias(valueIdentifier($), $.function_name),
      optional($._value_call_start),
      $.arguments,
    )),

    binary_expression: $ => choice(
      prec.left(2, seq($._value, arithmeticOperator($), $._value)),
      prec.left(1, seq($._value, arithmeticOperator($))),
    ),

    arguments: $ => seq(
      token.immediate('('),
      valueSequence($),
      ')',
    ),

    class_name: $ => choice(
      $.identifier,
      alias(choice(queryKeyword($), $._custom_property_component, $._escaped_identifier), $.identifier),
    ),

    at_keyword: _ => token(seq('@', idName)),

    js_comment: _ => token(prec(-1, seq('//', /[^\r\n]*/, optional('\r')))),

    comment: _ => token(blockComment()),

    plain_value: _ => plainValue(),

    // Outranks js_comment, which CSS lacks, so that `//` in a custom property value is two value tokens.
    _custom_slash: _ => token('/'),

    // CSS preprocessing turns a raw NUL into U+FFFD, a name code point.
    _custom_plain_value: _ => token(choice(seq(idNameStart, repeat(choice(nameContinue, cssEscape, '\0'))), /<[a-zA-Z-]+>\+?/)),

    // Plain values in generic pseudo arguments end at selector delimiters, so that compound and namespaced selectors
    // such as `a.b:hover` and `svg|a` keep their selector interpretation.
    _pseudo_plain_value: _ => plainValue('.#|>+~'),
  },
});

function atRuleComponent($, url, parenthesized, bracketed, custom = false) {
  // A custom value lexes each slash on its own, so its components take no glued slash pairs.
  const atRuleValue = rule => custom ? alias(rule, $.at_rule_value) : aliasAtRuleValue($, rule);
  return choice(
    custom ? alias($._at_rule_value, $.at_rule_value) : $.at_rule_value,
    atRuleValue(choice('>', '~', '+', '|')),
    atRuleValue(queryKeyword($)),
    alias($._at_rule_slash, $.at_rule_value),
    url,
    $.string_value,
    $.at_rule_delimiter,
    parenthesized,
    bracketed,
  );
}

function blockComment() {
  return seq(
    '/*',
    /[^*]*\*+([^/*][^*]*\*+)*/,
    '/',
  );
}

function aliasAtRuleValue($, rule) {
  return seq(alias(rule, $.at_rule_value), optional(gluedSlashPairs));
}

function layerOrScopeTail($, explicitPriority = 2, explicit = choice(';', $.block)) {
  return choice(prec.dynamic(explicitPriority, explicit), $._implicit_at_rule_end);
}

function importUrlModifiers($) {
  return repeat(choice(
    alias(choice($.identifier, $._escaped_identifier), $.plain_value),
    alias($._import_url_modifier, $.call_expression),
  ));
}

function terminatedDeclaration($, root = false) {
  return prec.dynamic(1, seq(
    declarationValue($, false, root),
    choice(seq(optional($._declaration_terminator_gap), ';'), $._unfinished_comment_boundary),
  ));
}

function declarationValue($, final = false, root = false) {
  const value = seq($._declaration_continuation, $._declaration_value);
  const customValue = choice(
    seq($._declaration_continuation, $._custom_declaration_value),
    seq($._custom_property_block_start, alias($._custom_value_braced, $.block_value)),
  );
  const components = component => seq(
    component,
    repeat(seq(optional(seq(optional($._declaration_comma_gap), ',')), component)),
  );
  const endOfValue = seq(
    optional($._declaration_boundary),
    ...(final ? [$._declaration_terminator_gap] : []),
  );
  const priority = seq(optional($._declaration_continuation), $.important);
  return choice(
    seq(
      alias(propertyIdentifier($), $.property_name),
      optional($._descendant_combinator),
      ':',
      $._declaration_value_start,
      choice(seq(components(value), optional(priority)), priority),
      endOfValue,
    ),
    prec.dynamic(root ? rootDeclarationPenalty : 0, seq(
      alias(root ? $._custom_property_component : $._custom_property_name, $.property_name),
      optional($._descendant_combinator),
      ':',
      $._declaration_value_start,
      choice(
        seq(repeat1(choice(
          customValue,
          seq(choice($._declaration_continuation, $._declaration_comma_gap), ','),
        )), optional(priority), endOfValue),
        seq($._declaration_continuation, $.important, endOfValue),
        seq(choice($._declaration_continuation, $._declaration_boundary), optional($._declaration_boundary)),
      ),
    )),
  );
}

function declarationBinaryExpression($, value) {
  return choice(
    prec.left(2, seq(value, $._declaration_operator_gap, arithmeticOperator($), $._declaration_operand_gap, value)),
    prec.left(1, seq(value, $._declaration_operator_gap, arithmeticOperator($))),
  );
}

function selectorOperand($) {
  return choice($._selector, $._recovery_identifier);
}

function propertyIdentifier($) {
  return choice(selectorIdentifier($, false), $._recovery_identifier, $._star_property_name);
}

function selectorIdentifier($, allowCustomProperty = true) {
  return choice(
    valueIdentifier($),
    'and',
    'or',
    $._escaped_identifier,
    selectorFunctionName,
    queryKeyword($),
    ...(allowCustomProperty ? [$._custom_property_component] : []),
  );
}

function valueUnit($) {
  return choice(
    $.unit,
    ...['from', 'to', 'only', 'selector'].map(name => alias(token.immediate(name), $.unit)),
  );
}

function groupRuleConflicts($, conflicts) {
  return conflicts.flatMap(group => {
    const withRuleList = group.map(symbol => {
      const rootName = `_root_${symbol.name}`;
      return /^(?:(?:media|supports|scope|container|layer)_statement|at_rule)$/.test(symbol.name) ? $[rootName] : symbol;
    });
    return group.some((symbol, index) => symbol !== withRuleList[index]) ? [group, withRuleList] : [group];
  });
}

function groupStatements(name, build) {
  return {
    [name]: $ => build($, $.block),
    [`_root_${name}`]: $ => build($, alias($._group_rule_block, $.block)),
  };
}

function valueIdentifier($) {
  return choice($.identifier, $.from, $.to, 'only', 'selector');
}

function featureIdentifier($) {
  return choice($.identifier, $.from, $.to);
}

function queryKeyword($) {
  return choice($._style_keyword, $._query_not, $._query_and, $._query_or);
}

function value($, binaryExpression, declaration = false, custom = false) {
  const containers = custom ? [
    alias($._custom_grid_value, $.grid_value),
    alias($._custom_parenthesized_value, $.parenthesized_value),
    alias(declaration ? $._custom_declaration_call_expression : $._custom_call_expression, $.call_expression),
  ] : [
    $.grid_value,
    $.parenthesized_value,
    declaration ? alias($._declaration_call_expression, $.call_expression) : $.call_expression,
  ];
  return choice(
    ...(custom ? [$._invalid_url, $._invalid_comment] : [seq(alias($._invalid_value_dot, $.plain_value), $.__error_recovery)]),
    prec(-1, choice(
      alias(valueIdentifier($), $.plain_value),
      custom ? alias($._custom_plain_value, $.plain_value) : $.plain_value,
      hashValue($, declaration),
      '#',
      declaration ? alias($._declaration_integer_value, $.integer_value) : $.integer_value,
      declaration ? alias($._declaration_float_value, $.float_value) : $.float_value,
      $.string_value,
      ...containers,
      binaryExpression,
      declaration ? prec.dynamic(4, $.url_value) : $.url_value,
      ...(custom ? [alias(token(prec(-2, '-')), $.plain_value)] : declaration ? [] : [$.important]),
      prec.dynamic(-1, alias(choice($._value_dot, $._value_ampersand, $._value_asterisk, '=', '?', valueAt, '|', '^', '$', '~', '<', '>', '+', custom ? $._custom_slash : valueSlash, '`', token(prec(-1, nonAsciiDelimiter))), $.plain_value)),
      alias(token(prec(-1, '%')), $.plain_value),
      alias(token(prec(-1, ':')), $.plain_value),
    )),
    ...(declaration ? [prec.dynamic(4, seq(
      alias($._escaped_identifier, $.plain_value),
      $._value_call_start,
    ))] : []),
    alias($._escaped_identifier, $.plain_value),
  );
}

function hashValue($, declaration) {
  const hash = choice($.color_value, $.hash_value);
  const tail = optional(alias($._hash_slash_tail, $.plain_value));
  return declaration ? seq(hash, optional($._hash_tail_gap), tail) : seq(hash, tail);
}

function arithmeticOperator($) {
  return choice('+', '-', '*', alias($._value_asterisk, '*'), alias($._binary_asterisk, '*'), valueSlash);
}

function valueSequence($) {
  return repeat(choice(',', ';', $._value));
}

function customNestedValues($) {
  return repeat(choice(',', ';', '!', $.important, alias($._custom_value_braced, $.at_rule_braced), $._custom_nested_value));
}

function pseudoArgument($) {
  return choice(
    prec.dynamic(1, seq($._selector, optional($._descendant_combinator))),
    prec.left(repeat1(seq(choice(pseudoComponent($), pseudoEscapedValue($)), optional($._descendant_combinator)))),
  );
}

function pseudoComponent($) {
  return choice(prec(-1, pseudoValue($)), alias($._pseudo_binary_expression, $.binary_expression));
}

function pseudoValue($) {
  return choice(
    alias(valueIdentifier($), $.plain_value),
    $.integer_value,
    $.float_value,
    $.string_value,
    $.parenthesized_value,
    $.call_expression,
    $.url_value,
    $.important,
    alias($._pseudo_plain_value, $.plain_value),
    $.color_value,
    $.grid_value,
    alias(token(seq('*-', genericName)), $.plain_value),
  );
}

function pseudoEscapedValue($) {
  return alias($._escaped_identifier, $.plain_value);
}

function plainValue(selectorDelimiters = '') {
  const continuation = new RegExp(`[^/\\s,;:!{}()\\[\\]${selectorDelimiters}]`);
  const slashContinuation = new RegExp(`\\/[^\\*\\s,;:!{}()\\[\\]${selectorDelimiters}]`);
  return token(choice(
    /<[a-zA-Z-]+>[+#]?/,
    seq(
      repeat(choice(/[-_]/, slashContinuation)),
      /[a-zA-Z]/,
      repeat(choice(continuation, slashContinuation)),
    ),
  ));
}

function cssKeyword(word) {
  return token(new RegExp(word, 'i'));
}

/** @param {RuleOrLiteral} prefix */
function escapedIdentifier(prefix) {
  return token(seq(
    prefix,
    repeat1(seq(
      '\\',
      choice(
        /[0-9a-fA-F]{1,6}(?:[ \t\n\f]|\r\n?)?/,
        /[^0-9a-fA-F\n\r\f]/,
      ),
      repeat(nameContinue),
    )),
  ));
}

/**
 * @param {RuleOrLiteral} separator
 *
 * @param {RuleOrLiteral} rule
 *
 * @returns {ChoiceRule}
 */
function sep(separator, rule) {
  return optional(sep1(separator, rule));
}

/**
 * @param {RuleOrLiteral} separator
 *
 * @param {RuleOrLiteral} rule
 *
 * @returns {SeqRule}
 */
function sep1(separator, rule) {
  return seq(rule, repeat(seq(separator, rule)));
}
