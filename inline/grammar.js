module.exports = grammar(require('../grammar.js'), {
  name: 'css_inline',
  rules: {
    stylesheet: $ => seq(repeat(choice(';', seq($.declaration, ';'))), optional($.declaration)),
  },
});
