#include "tree_sitter/alloc.h"
#include "tree_sitter/parser.h"

#include <string.h>

enum TokenType { COMMENT, JS_COMMENT, DESCENDANT_OPERATOR, PROPERTY_NAME, RULE_START, LINE_COMMENT_AHEAD, ERROR_RECOVERY };

typedef struct {
    // How far the scanner read ahead and what it found, so that a later scan inside that text does not read it again:
    // this keeps parsing linear. It depends only on the text, and the runtime creates a scanner for each parse, so all
    // branches of error recovery share it instead of serializing it, which would lose it with each dropped branch.
    uint32_t prelude_start;
    uint32_t prelude_end;
    bool prelude_has_block;
    uint32_t gap_start;
    uint32_t gap_end;
    uint32_t line_comment_text_start;
    uint32_t line_comment_text_end;
    // Where `//` starts a comment although no whitespace precedes it. This is the only serialized state.
    uint32_t line_comment_start;
} Scanner;

static bool is_space(int32_t c) { return c == ' ' || (c >= '\t' && c <= '\r'); }

static bool is_hex(int32_t c) { return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'); }

static bool is_name_start(int32_t c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_' || c > 0xA0 || c == '\\';
}

static bool is_name_character(int32_t c) { return is_name_start(c) || (c >= '0' && c <= '9') || c == '-'; }

static uint32_t position(TSLexer *lexer) {
    TSLexerPosition position;
    lexer->get_position(lexer, &position);
    return position.bytes;
}

static void advance(TSLexer *lexer) { lexer->advance(lexer, false); }

static void skip_escape(TSLexer *lexer) {
    advance(lexer);
    if (!is_hex(lexer->lookahead)) {
        if (!lexer->eof(lexer)) advance(lexer);
        return;
    }
    while (is_hex(lexer->lookahead)) advance(lexer);
    if (is_space(lexer->lookahead)) advance(lexer);
}

static void skip_name(TSLexer *lexer) {
    while (is_name_character(lexer->lookahead)) {
        if (lexer->lookahead == '\\') skip_escape(lexer);
        else advance(lexer);
    }
}

static void skip_line(TSLexer *lexer) {
    while (lexer->lookahead != '\n' && lexer->lookahead != '\r' && !lexer->eof(lexer)) advance(lexer);
}

// Skips whitespace and comments. Returns false at a `/` that starts no comment to skip, which it consumes.
static bool skip_gap(TSLexer *lexer, bool line_comments) {
    for (;;) {
        if (is_space(lexer->lookahead)) {
            advance(lexer);
            continue;
        }
        if (lexer->lookahead != '/') return true;
        advance(lexer);
        if (lexer->lookahead == '*') {
            advance(lexer);
            lexer->scan_block_comment(lexer, 0);
        } else if (line_comments && lexer->lookahead == '/') {
            skip_line(lexer);
        } else {
            return false;
        }
    }
}

// Skips a string up to its closing quote.
static void skip_string(TSLexer *lexer) {
    int32_t quote = lexer->lookahead;
    advance(lexer);
    while (lexer->lookahead != quote && lexer->lookahead != '\n' && !lexer->eof(lexer)) {
        if (lexer->lookahead == '\\') advance(lexer);
        advance(lexer);
    }
}

// Reads a declaration or a selector to the character that ends it and returns whether that character opens a block.
// code-gauge-allow functionNcss -- one flat switch over the characters that matter
static bool precedes_block(TSLexer *lexer) {
    unsigned depth = 0;
    while (!lexer->eof(lexer)) {
        int32_t c = lexer->lookahead;
        switch (c) {
            case '{': return true;
            case '}': return false;
            case ';':
                if (!depth) return false;
                break;
            case '(': case '[': depth++; break;
            case ')': case ']':
                // Error recovery can repeat this scan, so it must not read on from an unmatched bracket.
                if (!depth) return false;
                depth--;
                break;
            case '\\': skip_escape(lexer); continue;
            case '"': case '\'': skip_string(lexer); break;
            case '/':
                advance(lexer);
                // `//` may belong to a URL.
                if (lexer->lookahead == '*') {
                    advance(lexer);
                    lexer->scan_block_comment(lexer, 0);
                }
                continue;
        }
        advance(lexer);
    }
    return false;
}

// code-gauge-allow functionNcss -- a sequence of steps that share the lexer position
static bool scan_statement_start(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols) {
    TSLexerCheckpoint start;
    lexer->get_checkpoint(lexer, &start);
    // Old Internet Explorer reads the declaration `*zoom: 1`; no selector starts this way.
    bool star = lexer->lookahead == '*';
    if (star) advance(lexer);
    bool custom = false;
    if (lexer->lookahead == '-') {
        advance(lexer);
        custom = lexer->lookahead == '-';
    }
    if (!custom && !is_name_start(lexer->lookahead)) return false;
    skip_name(lexer);
    // Tailwind CSS removes the theme variables of a namespace with `--color-*: initial`.
    if (custom && lexer->lookahead == '*') advance(lexer);
    lexer->mark_end(lexer);
    // A line comment here would be read again at every name of a line that repeats `a//`.
    if (!skip_gap(lexer, false) || lexer->lookahead != ':') return false;
    advance(lexer);
    if (lexer->lookahead == ':') return false;
    lexer->result_symbol = PROPERTY_NAME;
    if (custom || star || is_space(lexer->lookahead) || !valid_symbols[RULE_START]) return true;
    uint32_t value_start = position(lexer);
    if (value_start < scanner->prelude_start || value_start >= scanner->prelude_end) {
        scanner->prelude_start = value_start;
        scanner->prelude_has_block = precedes_block(lexer);
        scanner->prelude_end = position(lexer);
    }
    if (!scanner->prelude_has_block) return true;
    lexer->mark_end_at(lexer, &start);
    lexer->result_symbol = RULE_START;
    return true;
}

// Scans the comment at a `/`. Returns false if none starts there.
static bool scan_comment(Scanner *scanner, TSLexer *lexer, bool line_comments, bool *is_gap) {
    advance(lexer);
    uint32_t start = position(lexer);
    // Inside a line comment that another branch of error recovery took, `//` starts no comment: a branch for each of
    // them would read the rest of the line again.
    if (start > scanner->line_comment_text_start && start < scanner->line_comment_text_end) line_comments = false;
    bool block = lexer->lookahead == '*';
    *is_gap = block || (lexer->lookahead == '/' && line_comments);
    if (!*is_gap) return false;
    if (block) {
        advance(lexer);
        lexer->scan_block_comment(lexer, 0);
    } else {
        skip_line(lexer);
        scanner->line_comment_text_start = start;
        scanner->line_comment_text_end = position(lexer);
    }
    lexer->mark_end(lexer);
    lexer->result_symbol = block ? COMMENT : JS_COMMENT;
    return true;
}

static bool scan_gap(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols, bool spaced) {
    uint32_t start_position = position(lexer);
    bool operator_allowed = spaced && !valid_symbols[ERROR_RECOVERY] && valid_symbols[DESCENDANT_OPERATOR] &&
        (start_position < scanner->gap_start || start_position >= scanner->gap_end);
    lexer->mark_end(lexer);
    TSLexerCheckpoint start;
    lexer->get_checkpoint(lexer, &start);
    bool is_gap = true;
    // Otherwise `//` belongs to a value such as a URL. This must not depend on the parse state: if some branches of
    // error recovery took it as a comment, each of them would read the rest of the line again.
    bool line_comments = spaced || start_position == scanner->line_comment_start;
    bool comment = lexer->lookahead == '/' && scan_comment(scanner, lexer, line_comments, &is_gap);
    if (comment) scanner->line_comment_start = position(lexer);
    if (!operator_allowed || !is_gap) return comment;
    bool complete = skip_gap(lexer, true);
    int32_t next = lexer->lookahead;
    if (complete && !lexer->eof(lexer) && !strchr("{},;)]>+~|", next < 0x80 ? next : 'a')) {
        lexer->mark_end_at(lexer, &start);
        scanner->line_comment_start = start_position;
        lexer->result_symbol = DESCENDANT_OPERATOR;
        return true;
    }
    scanner->gap_start = start_position;
    scanner->gap_end = position(lexer);
    return comment;
}

// Scans an empty token before a delimiter that `//` follows directly, to remember that a comment starts there. As an
// extra, the token is valid in every parse state and adds none.
static bool scan_line_comment_ahead(Scanner *scanner, TSLexer *lexer) {
    lexer->mark_end(lexer);
    advance(lexer);
    uint32_t end = position(lexer);
    if (lexer->lookahead != '/' || scanner->line_comment_start == end) return false;
    advance(lexer);
    scanner->line_comment_start = end;
    lexer->result_symbol = LINE_COMMENT_AHEAD;
    return lexer->lookahead == '/';
}

void *tree_sitter_css_external_scanner_create(void) { return ts_calloc(1, sizeof(Scanner)); }

void tree_sitter_css_external_scanner_destroy(void *payload) { ts_free(payload); }

unsigned tree_sitter_css_external_scanner_serialize(void *payload, char *buffer) {
    const Scanner *scanner = payload;
    memcpy(buffer, &scanner->line_comment_start, sizeof(uint32_t));
    return sizeof(uint32_t);
}

void tree_sitter_css_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
    Scanner *scanner = payload;
    scanner->line_comment_start = 0;
    if (length == sizeof(uint32_t)) memcpy(&scanner->line_comment_start, buffer, length);
}

bool tree_sitter_css_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
    bool recovering = valid_symbols[ERROR_RECOVERY];
    bool spaced = false;
    while (is_space(lexer->lookahead)) {
        lexer->advance(lexer, true);
        spaced = true;
    }
    switch (lexer->lookahead) {
        case ';': case '{': case '}':
            return scan_line_comment_ahead(payload, lexer);
    }
    if (lexer->lookahead == '/' || (spaced && valid_symbols[DESCENDANT_OPERATOR])) {
        return scan_gap(payload, lexer, valid_symbols, spaced);
    }
    return valid_symbols[PROPERTY_NAME] && !recovering && scan_statement_start(payload, lexer, valid_symbols);
}
