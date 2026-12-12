#ifndef TREE_SITTER_CSS_RECOVERY_NAMES_H_
#define TREE_SITTER_CSS_RECOVERY_NAMES_H_

#include "lexer.h"
#include "tokenTypes.h"
#include <string.h>

#define RECOVERY_NAME_CAPACITY (sizeof("layer") + 1)
typedef enum { NO_NAME, PLAIN_NAME, CUSTOM_NAME, KEYWORD_NAME, KEYFRAME_KEYWORD, TRUNCATED_NAME } RecoveryName;

static unsigned scan_recovery_name_hyphens(TSLexer *lexer, char *name);
static RecoveryName recovery_name_kind(const char *name, unsigned length, bool escaped);
static bool is_recovery_keyword(const char *name);

static bool can_scan_property_name(TSLexer *lexer, const bool *valid_symbols) {
    return (valid_symbols[RECOVERY_IDENTIFIER] || valid_symbols[CUSTOM_PROPERTY_NAME]) &&
        (is_unicode_whitespace(lexer->lookahead) || is_name_start(lexer->lookahead) || lexer->lookahead == '-' || lexer->lookahead == '\\');
}

static bool skip_property_whitespace(TSLexer *lexer) {
    bool new_line = false;
    while (is_unicode_whitespace(lexer->lookahead)) {
        new_line |= is_css_line_break(lexer->lookahead);
        skip(lexer);
    }
    return new_line;
}

static bool scan_percentage_integer(TSLexer *lexer) {
    while (is_digit(lexer->lookahead)) advance(lexer);
    lexer->result_symbol = INTEGER;
    return lexer->lookahead == '%';
}

static RecoveryName scan_recovery_name(TSLexer *lexer) {
    char name[RECOVERY_NAME_CAPACITY] = {0};
    unsigned length = scan_recovery_name_hyphens(lexer, name);
    if (length < 2 && !is_name_start(lexer->lookahead) && lexer->lookahead != '\\') return NO_NAME;
    bool escaped = false;
    while (is_name_character(lexer->lookahead) || lexer->lookahead == '\\') {
        int32_t character;
        if (lexer->lookahead == '\\') {
            lexer->mark_end(lexer);
            escaped = true;
        }
        if (!scan_name_character(lexer, &character)) return length ? TRUNCATED_NAME : NO_NAME;
        if (length < RECOVERY_NAME_CAPACITY - 1) name[length] = keyword_character(character);
        length++;
    }
    lexer->mark_end(lexer);
    return recovery_name_kind(name, length, escaped);
}

static unsigned scan_recovery_name_hyphens(TSLexer *lexer, char *name) {
    unsigned length = 0;
    while (length < 2 && lexer->lookahead == '-') {
        name[length++] = '-';
        advance(lexer);
    }
    return length;
}

static RecoveryName recovery_name_kind(const char *name, unsigned length, bool escaped) {
    if (name[0] == '-' && name[1] == '-') return length > 2 ? CUSTOM_NAME : TRUNCATED_NAME;
    if (escaped || length >= RECOVERY_NAME_CAPACITY) return PLAIN_NAME;
    if (!strcmp(name, "from") || !strcmp(name, "to")) return KEYFRAME_KEYWORD;
    return is_recovery_keyword(name) ? KEYWORD_NAME : PLAIN_NAME;
}

// The words of the cssKeyword tokens in grammar.js excluding at-rule names and the separately handled keyframe keywords.
static const char *const RECOVERY_KEYWORDS[] = {"and", "even", "layer", "not", "odd", "of", "or", "src", "style", "url"};

static bool is_recovery_keyword(const char *name) {
    for (unsigned i = 0; i < sizeof(RECOVERY_KEYWORDS) / sizeof(RECOVERY_KEYWORDS[0]); i++) {
        if (!strcmp(name, RECOVERY_KEYWORDS[i])) return true;
    }
    return false;
}

static bool scan_property_colon(TSLexer *lexer) {
    while (is_unicode_whitespace(lexer->lookahead) || lexer->lookahead == '/') {
        if (lexer->lookahead != '/') {
            advance(lexer);
            continue;
        }
        if (!scan_separator_comment(lexer)) {
            return false;
        }
    }
    return lexer->lookahead == ':';
}

// A competing pseudo-class parse can consume the rest of the line as a // comment inside an unquoted URL.
static bool url_before_unfinished_comment(TSLexer *lexer) {
    for (const char *p = "url"; *p; p++) {
        if (keyword_character(lexer->lookahead) != *p) return false;
        advance(lexer);
    }
    if (lexer->lookahead != '(' || !scan_unquoted_url_tail(lexer)) return false;
    advance(lexer);
    while (is_css_whitespace(lexer->lookahead)) advance(lexer);
    if (lexer->lookahead != '/') return false;
    advance(lexer);
    return lexer->lookahead == '*' && !scan_comment_body(lexer) && !is_eof(lexer);
}

#endif
