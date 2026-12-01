module.exports = grammar(require('../grammar.js'), {
  name: 'css_inline',
  rules: {
    stylesheet: $ => seq(
      repeat(choice(';', $.declaration, alias($._missing_declaration, $.declaration))),
      optional(alias($.last_declaration, $.declaration)),
    ),
  },
});
