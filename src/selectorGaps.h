#ifndef TREE_SITTER_CSS_SELECTOR_GAPS_H_
#define TREE_SITTER_CSS_SELECTOR_GAPS_H_

#include "lexer.h"

static bool scan_selector_gap(TSLexer *lexer, const bool *valid_symbols);
static bool finish_selector_gap(TSLexer *lexer, const bool *valid_symbols, bool comment);
static bool resumes_rule(TSLexer *lexer);
static bool resume_selector_gap(TSLexer *lexer, const bool *valid_symbols, const TSLexerCheckpoint *opener);
static bool select_gap_token(TSLexer *lexer, const bool *valid_symbols, bool comment, bool whitespace);
static bool scan_explicit_combinator(TSLexer *lexer);
static bool scan_gap_operator(TSLexer *lexer, int32_t first, bool allow_gap, bool comment);
static bool scan_descendant_operator(TSLexer *lexer, bool allow_descendant, bool allow_gap);
static bool scan_operator_gap(TSLexer *lexer, bool allow_gap);

static bool scan_selector_gap(TSLexer *lexer, const bool *valid_symbols) {
    lexer->mark_end(lexer);
    return finish_selector_gap(lexer, valid_symbols, false);
}

static bool finish_selector_gap(TSLexer *lexer, const bool *valid_symbols, bool comment) {
    bool whitespace = false;
    for (;;) {
        while (is_unicode_whitespace(lexer->lookahead)) {
            whitespace = true;
            advance(lexer);
        }
        if (lexer->lookahead != '/') break;
        TSLexerCheckpoint opener;
        lexer->get_checkpoint(lexer, &opener);
        advance(lexer);
        bool block = lexer->lookahead == '*';
        if (scan_comment_body(lexer)) {
            comment = true;
            continue;
        }
        if (!block || is_eof(lexer)) return false;
        return resume_selector_gap(lexer, valid_symbols, comment ? NULL : &opener);
    }
    return select_gap_token(lexer, valid_symbols, comment, whitespace);
}

static bool resume_selector_gap(TSLexer *lexer, const bool *valid_symbols, const TSLexerCheckpoint *opener) {
    TSLexerCheckpoint end;
    lexer->get_checkpoint(lexer, &end);
    while (is_unicode_whitespace(lexer->lookahead)) advance(lexer);
    int32_t first = lexer->lookahead;
    if (!select_gap_token(lexer, valid_symbols, true, true)) return false;
    if (lexer->result_symbol == COMBINATOR_GAP || !valid_symbols[UNFINISHED_SELECTOR_GAP]) return true;
    // A declaration can also look like a pseudo-class. Stop at the next comment so repeated openers cannot rescan a suffix.
    if (first != ']' && first != '{' && resumes_rule(lexer)) {
        lexer->result_symbol = UNFINISHED_SELECTOR_GAP;
        return true;
    }
    if (!opener || lexer->result_symbol == OPERATOR_GAP) return true;
    lexer->mark_start(lexer, opener);
    lexer->mark_end_at(lexer, &end);
    lexer->result_symbol = COMMENT;
    return valid_symbols[COMMENT];
}

static bool resumes_rule(TSLexer *lexer) {
    while (!is_eof(lexer)) {
        switch (lexer->lookahead) {
            case ';': case '}': case '/': return false;
            case '{': return true;
            case '\\': if (!scan_escape(lexer)) return false; break;
            case '"': case '\'': scan_quoted_component(lexer); break;
            default: advance(lexer); break;
        }
    }
    return false;
}

static bool select_gap_token(TSLexer *lexer, const bool *valid_symbols, bool comment, bool whitespace) {
    bool allow_descendant = valid_symbols[DESCENDANT_OP];
    bool allow_gap = valid_symbols[OPERATOR_GAP];
    int32_t first = lexer->lookahead;
    // A descendant gap here would let the combinator start a relative selector nested in a descendant selector.
    if (comment && whitespace && valid_symbols[COMBINATOR_GAP] && scan_explicit_combinator(lexer)) {
        lexer->result_symbol = COMBINATOR_GAP;
        return true;
    }
    bool descendant = allow_descendant && whitespace && (comment || first == '#' || first == '.' ||
        first == '[' || first == '-' || first == '*' ||
        first == '&' || first == ':' || first == '\\' || is_name_character(first));
    lexer->result_symbol = DESCENDANT_OP;
    return (whitespace && scan_gap_operator(lexer, first, allow_gap, comment)) || descendant;
}

// Called only after whitespace: a gap glued to the preceding component, as in `a/**/+b`, keeps `+` an adjacent-sibling
// combinator instead of a descendant gap before a relative selector.
// `first` is the character after the gap; a rejected combinator scan may already have advanced past it.
static bool scan_gap_operator(TSLexer *lexer, int32_t first, bool allow_gap, bool comment) {
    // A spaced gap containing a comment otherwise ends as a descendant combinator, which pseudo arithmetic such as
    // `1 /* c */ + 2` cannot take before its operator.
    if (allow_gap && comment && (first == '+' || first == '/')) {
        lexer->result_symbol = OPERATOR_GAP;
        return true;
    }
    return (first == '*' || first == '-') && scan_operator_gap(lexer, allow_gap);
}

// Called where the gap token is zero-width, so it may advance past the combinator to reject the `~=` attribute operator.
static bool scan_explicit_combinator(TSLexer *lexer) {
    int32_t combinator = lexer->lookahead;
    if (combinator != '>' && combinator != '~' && combinator != '+') return false;
    advance(lexer);
    return lexer->lookahead != '=';
}

static bool scan_descendant_operator(TSLexer *lexer, bool allow_descendant, bool allow_gap) {
    lexer->result_symbol = DESCENDANT_OP;
    if (lexer->lookahead == '*' || lexer->lookahead == '-') {
        return scan_operator_gap(lexer, allow_gap) || allow_descendant;
    }
    if (!allow_descendant) return false;
    if (lexer->lookahead == '#' || lexer->lookahead == '.' || lexer->lookahead == '[' ||
        lexer->lookahead == '&' || lexer->lookahead == '\\' || is_name_character(lexer->lookahead)) {
        return true;
    }
    return lexer->lookahead == ':';
}

// A gap before a spaced `*` or `-` gets its own token, which selectors accept as a descendant combinator and pseudo
// arithmetic accepts before its operator. Only these gaps fork the binary interpretation: forking it at every
// descendant gap made each failing fork fall back to error-mode lexing, which skips the whole remaining name run.
static bool scan_operator_gap(TSLexer *lexer, bool allow_gap) {
    advance(lexer);
    if (!allow_gap || !is_css_whitespace(lexer->lookahead)) {
        return false;
    }
    lexer->result_symbol = OPERATOR_GAP;
    return true;
}

#endif
