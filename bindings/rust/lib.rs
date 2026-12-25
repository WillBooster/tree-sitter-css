//! This crate provides CSS language support for the [tree-sitter] parsing library.
//!
//! Typically, you will use the [`LANGUAGE`] constant to add this language to a
//! tree-sitter [`Parser`], and then use the parser to parse some code:
//!
//! ```
//! let code = ".foo {\n  color: red;\n}\n";
//! let mut parser = tree_sitter::Parser::new();
//! let language = tree_sitter_css::LANGUAGE;
//! parser
//!     .set_language(&language.into())
//!     .expect("Error loading CSS parser");
//! let tree = parser.parse(code).unwrap();
//! assert!(!tree.root_node().has_error());
//! ```
//!
//! [`Parser`]: https://docs.rs/willbooster-tree-sitter/53.0.2/tree_sitter/struct.Parser.html
//! [tree-sitter]: https://tree-sitter.github.io/

use tree_sitter_language::LanguageFn;

unsafe extern "C" {
    fn tree_sitter_css() -> *const ();
    fn tree_sitter_css_inline() -> *const ();
}

/// The tree-sitter [`LanguageFn`] for this grammar.
pub const LANGUAGE: LanguageFn = unsafe { LanguageFn::from_raw(tree_sitter_css) };

/// The language for parsing a CSS declaration list, such as a style attribute value.
pub const LANGUAGE_INLINE: LanguageFn = unsafe { LanguageFn::from_raw(tree_sitter_css_inline) };

/// The content of the [`node-types.json`] file for this grammar.
///
/// [`node-types.json`]: https://tree-sitter.github.io/tree-sitter/using-parsers/6-static-node-types
pub const NODE_TYPES: &str = include_str!("../../src/node-types.json");

/// The content of the node types file for the inline declaration grammar.
pub const INLINE_NODE_TYPES: &str = include_str!("../../inline/src/node-types.json");

#[cfg(test)]
mod tests {
    #[test]
    fn parses_stylesheets_and_inline_declarations() {
        let mut parser = tree_sitter::Parser::new();
        for (language, source, kind) in [
            (super::LANGUAGE, "a:hover {}", "rule_set"),
            (super::LANGUAGE_INLINE, "color: red", "declaration"),
        ] {
            parser.set_language(&language.into()).unwrap();
            let tree = parser.parse(source).unwrap();
            let root = tree.root_node();
            assert!(!root.has_error());
            assert_eq!(root.named_child(0).unwrap().kind(), kind);
        }
    }
}
