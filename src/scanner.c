// code-gauge-allow-file fileNcss -- Shared scanner state and memoized probes stay together to preserve their cursor invariants.
#include "tree_sitter/parser.h"
#include "tree_sitter/alloc.h"
#include "tree_sitter/array.h"
#include "lexer.h"
#include "keyframeNames.h"

#include <string.h>
#include <limits.h>

#define NO_PROBE_ORIGIN UINT32_MAX

typedef Array(char) SupportsDelimiters;
typedef struct { uint32_t byte; uint32_t origin; bool used; bool result; } Memo;
typedef struct { uint32_t byte; unsigned depth; size_t previous; bool result; } ProbePrefix;
typedef struct {
    uint32_t active_origin;
    uint32_t probe_origin;
    size_t pending;
    Memo *memo;
    size_t count;
    size_t capacity;
    ProbePrefix *prefixes;
    size_t prefix_count;
    size_t prefix_capacity;
    SupportsDelimiters delimiters;
} Scanner;

enum TokenType {
    DESCENDANT_OP,
    ERROR_RECOVERY,
    AT_RULE_SLASH,
    IMPLICIT_AT_RULE_END,
    RAW_AT_RULE_URL,
    VALUE_DOT,
    INVALID_VALUE_DOT,
    VALUE_AMPERSAND,
    VALUE_ASTERISK,
    LAYER_NAME_IDENTIFIER,
    LAYER_NAME_PREFIX,
    IMPORT_SUPPORTS_START,
    IMPORT_LAYER_START,
    INVALID_IMPORT_SUPPORTS,
    INVALID_IMPORT_LAYER,
    HASH_SLASH_TAIL,
    OPERATOR_GAP,
    COMBINATOR_GAP,
    BINARY_ASTERISK,
    DECLARATION_CONTINUATION,
    DECLARATION_OPERATOR_GAP,
    VALUE_CALL_START,
    VALUE_UNIT_START,
    RECOVERY_IDENTIFIER,
    DECLARATION_BOUNDARY,
    DECLARATION_OPERAND_GAP,
    HASH_TAIL_GAP,
    VALUE_NUMBER_END,
    DECLARATION_TERMINATOR_GAP,
    DECLARATION_COMMA_GAP,
    DECLARATION_VALUE_START,
    MISSING_DECLARATION_VALUE,
    KEYFRAMES_NAME,
    RECOVERY_NAME,
    CUSTOM_PROPERTY_BLOCK_START,
    CUSTOM_PROPERTY_NAME,
    CUSTOM_NETWORK_URL,
    CUSTOM_NETWORK_GROUP_START,
    CUSTOM_NETWORK_SEPARATOR,
    CUSTOM_NETWORK_TAIL,
};

typedef enum { DECLARATION_COMPONENT, DECLARATION_PREFIX, DECLARATION_HASH_TAIL, DECLARATION_EXTRA, DECLARATION_UNTERMINATED_COMMENT } DeclarationGap;
typedef enum { NO_HASH_GAP, HASH_GAP_START, HASH_GAP_TAIL } HashGapContext;
// A truncated name ends before a malformed escape.
#define RECOVERY_NAME_CAPACITY (sizeof("layer") + 1)
typedef enum { NO_NAME, PLAIN_NAME, CUSTOM_NAME, KEYWORD_NAME, TRUNCATED_NAME } RecoveryName;

static bool can_scan_property_name(TSLexer *lexer, const bool *valid_symbols);
static bool scan_property_name(TSLexer *lexer, const bool *valid_symbols, bool recovering);
static TSSymbol custom_network_continuation_token(const TSLexer *lexer, const bool *valid_symbols);
static bool scan_custom_network_continuation(TSLexer *lexer, TSSymbol token);
static RecoveryName scan_recovery_name(TSLexer *lexer);
static unsigned scan_recovery_name_hyphens(TSLexer *lexer, char *name);
static RecoveryName recovery_name_kind(const char *name, unsigned length, bool escaped);
static bool is_recovery_keyword(const char *name);
static bool can_scan_rule_gap(TSLexer *lexer, const bool *valid_symbols);
static bool scan_rule_gap(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols);
static bool scan_value_or_rule_slash(TSLexer *lexer, const bool *valid_symbols, bool whitespace);
static bool is_custom_slash_delimiter(int32_t character);
static bool scan_implicit_at_rule_end(TSLexer *lexer, const bool *valid_symbols);
static bool scan_import_condition_start(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols);
static bool scan_import_layer_body_end(Scanner *scanner, TSLexer *lexer);
static void scan_invalid_import_end(TSLexer *lexer);
static bool scan_invalid_import_delimiter(TSLexer *lexer);
static bool scan_import_component_list(Scanner *scanner, TSLexer *lexer, int32_t terminator);
static bool scan_import_components(Scanner *scanner, TSLexer *lexer, int32_t terminator);
static bool is_import_components_end(int32_t character, int32_t terminator);
static bool scan_import_component(TSLexer *lexer, SupportsDelimiters *delimiters, int32_t terminator, bool *component);
static bool scan_supports_body_end(Scanner *scanner, TSLexer *lexer, bool supports_allowed);
static bool scan_layer_tail(Scanner *scanner, TSLexer *lexer);
static bool is_import_tail_start(int32_t character);
static bool scan_supports_word(TSLexer *lexer);
static bool scan_import_word(TSLexer *lexer, char *name, unsigned capacity, unsigned *length);
static bool scan_supports_url(TSLexer *lexer);
static bool scan_supports_string(TSLexer *lexer);
static bool scan_supports_slash(TSLexer *lexer, bool *component, bool url_allowed);
static bool scan_layer_name_or_slash(TSLexer *lexer, const bool *valid_symbols);
static bool skip_rule_whitespace(TSLexer *lexer, const bool *valid_symbols);
static bool scan_layer_name_identifier(TSLexer *lexer, const bool *valid_symbols);
static bool scan_layer_name_token(TSLexer *lexer);
static bool scan_layer_name_tail(TSLexer *lexer, char *prefix, unsigned length);
static bool scan_name_character(TSLexer *lexer, int32_t *character);
static bool scan_component_gap(TSLexer *lexer, bool *whitespace);
static bool can_scan_value_join(TSLexer *lexer, const bool *valid_symbols);
static bool scan_value_join(TSLexer *lexer, const bool *valid_symbols);
static bool can_scan_initial_declaration(const bool *valid_symbols);
static bool scan_initial_declaration_component(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols);
static TSSymbol declaration_prefix_token(DeclarationGap gap, const bool *valid_symbols, bool arithmetic, TSSymbol current);
static bool can_continue_declaration(Scanner *scanner, TSLexer *lexer, uint32_t start, bool initial);
static bool scan_custom_property_block_start(TSLexer *lexer, const bool *valid_symbols, DeclarationGap gap, bool consumed_prefix);
static bool scan_declaration_continuation(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols);
static bool scan_declaration_continuation_from(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols, TSLexerPosition start, bool after_slash);
static HashGapContext declaration_hash_context(const bool *valid_symbols);
static TSSymbol declaration_delimiter_token(TSLexer *lexer);
static Memo *find_probe(Scanner *scanner, uint32_t byte);
static bool scan_arithmetic_prefix(TSLexer *lexer);
static bool scan_unicode_value_gap(TSLexer *lexer, bool *newline);
static DeclarationGap scan_declaration_gap(TSLexer *lexer, bool *newline, bool *arithmetic, bool *consumed_prefix, HashGapContext hash_context, bool after_slash, bool custom);
static bool scan_declaration_marker(TSLexer *lexer, bool *arithmetic);
static DeclarationGap scan_declaration_slash_tail(TSLexer *lexer, bool *arithmetic, HashGapContext context, bool defer_hash, bool custom);
static bool scan_custom_declaration_slash(TSLexer *lexer, bool adjacent);
static bool scan_value_dot(TSLexer *lexer, bool allow_invalid);
static bool scan_value_selector_prefix(Scanner *scanner, TSLexer *lexer, TSSymbol symbol, const bool *valid_symbols);
static bool probe_selector_boundary(Scanner *scanner, TSLexer *lexer, uint32_t byte, bool witness);
static bool remember_probe(Scanner *scanner, bool result, unsigned brace_depth, bool witness);
static void finish_probe_level(Scanner *scanner, unsigned depth);
static void record_probe_prefix(Scanner *scanner, uint32_t byte, unsigned depth);
static Memo *memo_slot(Scanner *scanner, uint32_t byte);
static void grow_memo(Scanner *scanner);
static bool scan_dot_following_gap(TSLexer *lexer);
static bool scan_hash_slash_tail(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols);
static bool scan_selector_gap(TSLexer *lexer, const bool *valid_symbols);
static bool finish_selector_gap(TSLexer *lexer, const bool *valid_symbols, bool comment);
static bool scan_explicit_combinator(TSLexer *lexer);
static bool scan_gap_operator(TSLexer *lexer, int32_t first, bool allow_gap, bool comment);
static bool scan_property_colon(TSLexer *lexer);
static bool scan_separator_comment(TSLexer *lexer);
static bool scan_at_rule_slash_tail(TSLexer *lexer, const bool *valid_symbols, bool allow_descendant);
static bool scan_raw_at_rule_url(TSLexer *lexer, bool emit_token);
static bool scan_descendant_operator(TSLexer *lexer, bool allow_descendant, bool allow_gap);
static bool scan_operator_gap(TSLexer *lexer, bool allow_gap);

void *tree_sitter_css_external_scanner_create(void) {
    Scanner *scanner = ts_calloc(1, sizeof(Scanner));
    scanner->active_origin = NO_PROBE_ORIGIN;
    return scanner;
}

void tree_sitter_css_external_scanner_destroy(void *payload) {
    Scanner *scanner = payload;
    ts_free(scanner->memo);
    ts_free(scanner->prefixes);
    array_delete(&scanner->delimiters);
    ts_free(scanner);
}

// GLR branches share scanner->memo; each branch restores the probe origin whose entries are valid on its path.
unsigned tree_sitter_css_external_scanner_serialize(void *payload, char *buffer) {
    Scanner *scanner = payload;
    memcpy(buffer, &scanner->active_origin, sizeof(uint32_t));
    return sizeof(uint32_t);
}

void tree_sitter_css_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
    Scanner *scanner = payload;
    scanner->active_origin = NO_PROBE_ORIGIN;
    if (length != sizeof(uint32_t)) return;
    memcpy(&scanner->active_origin, buffer, sizeof(uint32_t));
}

// code-gauge-allow functionCognitiveComplexity -- Ordered token dispatch preserves precedence; splitting it only moves these conditions.
// code-gauge-allow functionNcss -- Each branch dispatches a token family in precedence order.
bool tree_sitter_css_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
    Scanner *scanner = payload;
    if (valid_symbols[ERROR_RECOVERY]) {
        return valid_symbols[RECOVERY_IDENTIFIER] && scan_property_name(lexer, valid_symbols, true);
    }
    if (scan_implicit_at_rule_end(lexer, valid_symbols)) return true;
    if (valid_symbols[KEYFRAMES_NAME]) {
        lexer->result_symbol = KEYFRAMES_NAME;
        return scan_keyframes_name(lexer);
    }
    if (valid_symbols[IMPORT_SUPPORTS_START] || valid_symbols[IMPORT_LAYER_START]) {
        return scan_import_condition_start(scanner, lexer, valid_symbols);
    }
    if (valid_symbols[LAYER_NAME_IDENTIFIER] || valid_symbols[LAYER_NAME_PREFIX]) {
        return scan_layer_name_or_slash(lexer, valid_symbols);
    }
    if (can_scan_property_name(lexer, valid_symbols)) return scan_property_name(lexer, valid_symbols, false);
    TSSymbol network = custom_network_continuation_token(lexer, valid_symbols);
    if (network) return scan_custom_network_continuation(lexer, network);
    if (can_scan_initial_declaration(valid_symbols)) return scan_initial_declaration_component(scanner, lexer, valid_symbols);
    if (can_scan_value_join(lexer, valid_symbols)) return scan_value_join(lexer, valid_symbols);
    if (valid_symbols[VALUE_AMPERSAND] && lexer->lookahead == '&') return scan_value_selector_prefix(scanner, lexer, VALUE_AMPERSAND, valid_symbols);
    if (valid_symbols[VALUE_ASTERISK] && lexer->lookahead == '*') return scan_value_selector_prefix(scanner, lexer, VALUE_ASTERISK, valid_symbols);
    if (valid_symbols[VALUE_DOT] && lexer->lookahead == '.') return scan_value_dot(lexer, valid_symbols[INVALID_VALUE_DOT]);
    if (valid_symbols[HASH_SLASH_TAIL] && !valid_symbols[AT_RULE_SLASH] && lexer->lookahead == '/') {
        return scan_hash_slash_tail(scanner, lexer, valid_symbols);
    }
    if (valid_symbols[DECLARATION_CONTINUATION] || valid_symbols[DECLARATION_OPERATOR_GAP] || valid_symbols[DECLARATION_BOUNDARY] || valid_symbols[DECLARATION_OPERAND_GAP] || valid_symbols[HASH_TAIL_GAP] || valid_symbols[DECLARATION_TERMINATOR_GAP] || valid_symbols[DECLARATION_COMMA_GAP] || valid_symbols[CUSTOM_PROPERTY_BLOCK_START]) {
        return valid_symbols[VALUE_ASTERISK] ? scan_rule_gap(scanner, lexer, valid_symbols)
            : scan_declaration_continuation(scanner, lexer, valid_symbols);
    }
    if (valid_symbols[DESCENDANT_OP] && !valid_symbols[AT_RULE_SLASH] &&
        (is_unicode_whitespace(lexer->lookahead) || lexer->lookahead == '/')) {
        return scan_selector_gap(lexer, valid_symbols);
    }
    return can_scan_rule_gap(lexer, valid_symbols) && scan_rule_gap(scanner, lexer, valid_symbols);
}

static TSSymbol custom_network_continuation_token(const TSLexer *lexer, const bool *valid_symbols) {
    int32_t character = lexer->lookahead;
    if (valid_symbols[CUSTOM_NETWORK_GROUP_START] &&
        (character == '(' || character == '\'' || character == '"')) return CUSTOM_NETWORK_GROUP_START;
    if (valid_symbols[CUSTOM_NETWORK_SEPARATOR] && character == '/') return CUSTOM_NETWORK_SEPARATOR;
    return valid_symbols[CUSTOM_NETWORK_TAIL] ? CUSTOM_NETWORK_TAIL : 0;
}

static bool scan_custom_network_continuation(TSLexer *lexer, TSSymbol token) {
    lexer->result_symbol = token;
    if (token == CUSTOM_NETWORK_TAIL) return scan_custom_network_suffix(lexer);
    if (token == CUSTOM_NETWORK_SEPARATOR) {
        advance(lexer);
        if (lexer->lookahead == '*') return false;
    }
    lexer->mark_end(lexer);
    return true;
}

static bool can_scan_property_name(TSLexer *lexer, const bool *valid_symbols) {
    return (valid_symbols[RECOVERY_IDENTIFIER] || valid_symbols[CUSTOM_PROPERTY_NAME]) &&
        (is_unicode_whitespace(lexer->lookahead) || is_name_start(lexer->lookahead) || lexer->lookahead == '-' || lexer->lookahead == '\\');
}

static bool scan_implicit_at_rule_end(TSLexer *lexer, const bool *valid_symbols) {
    if (!valid_symbols[IMPLICIT_AT_RULE_END]) return false;
    lexer->mark_end(lexer);
    while (is_css_whitespace(lexer->lookahead)) skip(lexer);
    if (lexer->lookahead != '}' && !is_eof(lexer)) return false;
    TSLexerCheckpoint prelude_end;
    lexer->get_mark_end_checkpoint(lexer, &prelude_end);
    lexer->mark_start(lexer, &prelude_end);
    lexer->result_symbol = IMPLICIT_AT_RULE_END;
    return true;
}

static bool scan_property_name(TSLexer *lexer, const bool *valid_symbols, bool recovering) {
    while (is_unicode_whitespace(lexer->lookahead)) skip(lexer);
    RecoveryName name = scan_recovery_name(lexer);
    if (name == NO_NAME) return false;
    // The keyword tokens leave name tokens out of the error-recovery lexer, so a name that is no keyword is skipped
    // whole here; skipping it a character at a time would rescan the rest of it each time.
    lexer->result_symbol = RECOVERY_NAME;
    if (name == TRUNCATED_NAME) return recovering;
    if (!scan_property_colon(lexer)) return recovering && name != KEYWORD_NAME;
    lexer->result_symbol = RECOVERY_IDENTIFIER;
    if (recovering) return true;
    if (name == CUSTOM_NAME) {
        lexer->result_symbol = CUSTOM_PROPERTY_NAME;
        return valid_symbols[CUSTOM_PROPERTY_NAME];
    }
    if (!valid_symbols[RECOVERY_IDENTIFIER]) return false;
    advance(lexer);
    bool newline = false;
    bool arithmetic = false;
    bool consumed_prefix = false;
    DeclarationGap gap = scan_declaration_gap(lexer, &newline, &arithmetic, &consumed_prefix, NO_HASH_GAP, false, false);
    return gap == DECLARATION_COMPONENT && !consumed_prefix &&
        (lexer->lookahead == '}' || lexer->lookahead == ';' ||
         lexer->lookahead == '>' || lexer->lookahead == '@' || (lexer->lookahead == ':' && newline) || is_eof(lexer));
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
    return !escaped && length < RECOVERY_NAME_CAPACITY && is_recovery_keyword(name) ? KEYWORD_NAME : PLAIN_NAME;
}

// The words of the cssKeyword tokens in grammar.js other than at-rule names, which the error-recovery lexer reads.
static const char *const RECOVERY_KEYWORDS[] = {"and", "even", "from", "layer", "not", "odd", "of", "or", "src", "style", "to", "url"};

static bool is_recovery_keyword(const char *name) {
    for (unsigned i = 0; i < sizeof(RECOVERY_KEYWORDS) / sizeof(RECOVERY_KEYWORDS[0]); i++) {
        if (!strcmp(name, RECOVERY_KEYWORDS[i])) return true;
    }
    return false;
}

static bool scan_import_condition_start(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols) {
    while (is_css_whitespace(lexer->lookahead)) skip(lexer);
    char name[9] = {0};
    unsigned length = 0;
    if (!scan_import_word(lexer, name, sizeof(name), &length)) return false;
    bool layer = length == 5 && valid_symbols[IMPORT_LAYER_START] && !strcmp(name, "layer");
    bool supports = length == 8 && valid_symbols[IMPORT_SUPPORTS_START] && !strcmp(name, "supports");
    if ((!layer && !supports) || lexer->lookahead != '(') return false;
    advance(lexer);
    lexer->mark_end(lexer);
    lexer->result_symbol = layer ? IMPORT_LAYER_START : IMPORT_SUPPORTS_START;
    if (layer ? scan_import_layer_body_end(scanner, lexer) : scan_import_component_list(scanner, lexer, ')')) return true;
    scan_invalid_import_end(lexer);
    lexer->result_symbol = layer ? INVALID_IMPORT_LAYER : INVALID_IMPORT_SUPPORTS;
    return true;
}

static void scan_invalid_import_end(TSLexer *lexer) {
    if (lexer->lookahead == '\'' || lexer->lookahead == '"') scan_supports_string(lexer);
    lexer->mark_end(lexer);
    for (;;) {
        bool whitespace = false;
        if (!scan_component_gap(lexer, &whitespace)) {
            lexer->mark_end(lexer);
            if (is_eof(lexer)) return;
            continue;
        }
        lexer->mark_end(lexer);
        if (!scan_invalid_import_delimiter(lexer)) return;
        lexer->mark_end(lexer);
    }
}

static bool scan_invalid_import_delimiter(TSLexer *lexer) {
    if (lexer->lookahead == '[') {
        advance(lexer);
        return lexer->lookahead == '[' || lexer->lookahead == ']' ||
            lexer->lookahead == ')' || lexer->lookahead == ';';
    }
    if (lexer->lookahead != ')' && lexer->lookahead != ';' && lexer->lookahead != ']') return false;
    advance(lexer);
    return true;
}

static bool scan_import_layer_body_end(Scanner *scanner, TSLexer *lexer) {
    for (;;) {
        bool whitespace = false;
        if (!scan_component_gap(lexer, &whitespace)) return false;
        if (is_eof(lexer)) return false;
        switch (lexer->lookahead) {
            case ')': return scan_supports_body_end(scanner, lexer, true);
            case '\'': case '"': return false;
            case ';': case '{': case '}': return true;
            default: {
                int32_t character;
                if (!scan_name_character(lexer, &character)) return false;
            }
        }
    }
}

static bool scan_import_component_list(Scanner *scanner, TSLexer *lexer, int32_t terminator) {
    array_clear(&scanner->delimiters);
    return scan_import_components(scanner, lexer, terminator);
}

// code-gauge-allow functionCognitiveComplexity -- Delimiter-stack transitions must preserve the order of cursor updates.
static bool scan_import_components(Scanner *scanner, TSLexer *lexer, int32_t terminator) {
    SupportsDelimiters *delimiters = &scanner->delimiters;
    bool component = false;
    while (!is_eof(lexer)) {
        int32_t character = lexer->lookahead;
        if (!delimiters->size) {
            if (is_import_components_end(character, terminator)) {
                return terminator == ';' || (component && scan_supports_body_end(scanner, lexer, false));
            }
            if (character == ')' || character == ']' || character == '}' || character == ';') return false;
            if (terminator == ';' && (character == '\'' || character == '"')) return false;
        }
        if (!scan_import_component(lexer, delimiters, terminator, &component)) return false;
    }
    return terminator == ';' && !delimiters->size;
}

static bool is_import_components_end(int32_t character, int32_t terminator) {
    // A rule, at-rule or block end after an import missing its `;` ends the tail, as it does without a condition.
    bool statement_boundary = character == '{' || character == '@' || character == '}';
    return character == terminator || (terminator == ';' && statement_boundary);
}

static bool scan_import_component(TSLexer *lexer, SupportsDelimiters *delimiters, int32_t terminator, bool *component) {
    int32_t character = lexer->lookahead;
    if (is_css_whitespace(character)) { advance(lexer); return true; }
    // Outside parentheses the media tail has no at_rule_url, so `//` there always starts a js_comment.
    if (character == '/') return scan_supports_slash(lexer, component, delimiters->size || terminator != ';');
    *component = true;
    if (character == '\'' || character == '"') return scan_supports_string(lexer);
    if (is_name_character(character) || character >= 0x80 || character == '\\' || character == '#' || character == '@') {
        return scan_supports_word(lexer);
    }
    switch (character) {
        case ')': case ']': case '}':
            if (!delimiters->size || array_pop(delimiters) != character) return false;
            break;
        case '(': array_push(delimiters, ')'); break;
        case '[': array_push(delimiters, ']'); break;
        case '{': array_push(delimiters, '}'); break;
    }
    advance(lexer);
    return true;
}

static bool scan_supports_body_end(Scanner *scanner, TSLexer *lexer, bool supports_allowed) {
    advance(lexer);
    bool whitespace = false;
    if (!scan_component_gap(lexer, &whitespace)) return false;
    if (!is_eof(lexer) && !is_import_tail_start(lexer->lookahead)) return false;
    return supports_allowed ? scan_layer_tail(scanner, lexer) : scan_import_component_list(scanner, lexer, ';');
}

// Besides media queries, a tail may start the rule, at-rule or block end that follows an import missing its `;`. `[`
// and quotes are excluded so that malformed attribute selectors and quoted conditions recover as invalid fragments.
static bool is_import_tail_start(int32_t character) {
    switch (character) {
        case '-': case '\\': case '(': case ';': case '.': case '#': case ':': case '*': case '@': case '}':
            return true;
        default:
            return is_name_start(character);
    }
}

// Scans a supports() after a layer with the body rules of a direct supports() lookahead, so a malformed body recovers
// at the same position with or without a preceding layer.
static bool scan_layer_tail(Scanner *scanner, TSLexer *lexer) {
    char name[9] = {0};
    unsigned length = 0;
    if (!scan_import_word(lexer, name, sizeof(name), &length)) return false;
    if (lexer->lookahead == '(' && length == 8 && !strcmp(name, "supports")) {
        advance(lexer);
        return scan_import_component_list(scanner, lexer, ')');
    }
    if (lexer->lookahead == '(' && length == 3 && !strcmp(name, "url") && !scan_supports_url(lexer)) return false;
    return scan_import_component_list(scanner, lexer, ';');
}

static bool scan_supports_word(TSLexer *lexer) {
    char name[4] = {0};
    unsigned length = 0;
    bool prefixed = lexer->lookahead == '#' || lexer->lookahead == '@';
    if (prefixed) advance(lexer);
    if (!scan_import_word(lexer, name, sizeof(name), &length)) return false;
    if (!prefixed && length == 3 && !strcmp(name, "url") && lexer->lookahead == '(') {
        return scan_supports_url(lexer);
    }
    return true;
}

static bool scan_import_word(TSLexer *lexer, char *name, unsigned capacity, unsigned *length) {
    while (is_name_character(lexer->lookahead) || lexer->lookahead >= 0x80 || lexer->lookahead == '\\') {
        int32_t character;
        if (!scan_name_character(lexer, &character)) return false;
        if (*length < capacity - 1) name[*length] = keyword_character(character);
        (*length)++;
    }
    return true;
}

static bool scan_supports_url(TSLexer *lexer) {
    advance(lexer);
    while (!is_eof(lexer)) {
        if (lexer->lookahead == '\\') {
            if (!scan_escape(lexer)) return false;
        } else if (lexer->lookahead == '\'' || lexer->lookahead == '"') {
            if (!scan_supports_string(lexer)) return false;
        } else if (lexer->lookahead == ')') {
            advance(lexer);
            return true;
        } else {
            advance(lexer);
        }
    }
    return false;
}

static bool scan_supports_string(TSLexer *lexer) {
    int32_t quote = lexer->lookahead;
    advance(lexer);
    while (!is_eof(lexer)) {
        int32_t character = lexer->lookahead;
        if (character == '\n' || character == '\r' || character == '\f') return false;
        advance(lexer);
        if (character == quote) return true;
        if (character == '\\' && !is_eof(lexer)) {
            bool carriage_return = lexer->lookahead == '\r';
            advance(lexer);
            if (carriage_return && lexer->lookahead == '\n') advance(lexer);
        }
    }
    return false;
}

static bool scan_supports_slash(TSLexer *lexer, bool *component, bool url_allowed) {
    advance(lexer);
    if (lexer->lookahead == '*') return scan_comment_body(lexer);
    if (lexer->lookahead != '/') { *component = true; return true; }
    advance(lexer);
    if (url_allowed && !is_eof(lexer) && is_at_rule_url_character(lexer->lookahead)) {
        *component = true;
        return scan_raw_at_rule_url(lexer, false);
    }
    skip_line_comment(lexer);
    return true;
}

// The generic at-rule fallback after `@layer` shares these states, so a slash keeps its at-rule scan.
static bool scan_layer_name_or_slash(TSLexer *lexer, const bool *valid_symbols) {
    bool whitespace = skip_rule_whitespace(lexer, valid_symbols);
    if (lexer->lookahead == '/' && valid_symbols[AT_RULE_SLASH]) {
        lexer->mark_end(lexer);
        advance(lexer);
        return scan_at_rule_slash_tail(lexer, valid_symbols, whitespace && valid_symbols[DESCENDANT_OP]);
    }
    return scan_layer_name_identifier(lexer, valid_symbols);
}

static bool skip_rule_whitespace(TSLexer *lexer, const bool *valid_symbols) {
    bool any = false;
    while (valid_symbols[RAW_AT_RULE_URL] ? is_regex_whitespace(lexer->lookahead) : is_unicode_whitespace(lexer->lookahead)) {
        any = true;
        skip(lexer);
    }
    return any;
}

static bool scan_layer_name_identifier(TSLexer *lexer, const bool *valid_symbols) {
    while (is_css_whitespace(lexer->lookahead)) skip(lexer);
    if (!scan_layer_name_token(lexer)) {
        return false;
    }
    // A name directly followed by `(` is a function token, such as the `url(` of an at_rule_url, not a layer name.
    if (lexer->lookahead == '(') return false;
    lexer->mark_end(lexer);
    lexer->result_symbol = LAYER_NAME_IDENTIFIER;
    bool whitespace = false;
    if (scan_component_gap(lexer, &whitespace) && lexer->lookahead == '.' && !whitespace) {
        advance(lexer);
        if (scan_component_gap(lexer, &whitespace) && !whitespace && scan_layer_name_token(lexer)) {
            lexer->result_symbol = LAYER_NAME_PREFIX;
        }
    }
    return valid_symbols[lexer->result_symbol];
}

static bool scan_layer_name_token(TSLexer *lexer) {
    bool hyphen = lexer->lookahead == '-';
    if (lexer->lookahead == '-') {
        advance(lexer);
        if (lexer->lookahead == '-') {
            advance(lexer);
            return scan_layer_name_tail(lexer, "--", 2);
        }
    }
    if (!(lexer->lookahead == '\\' || is_name_start(lexer->lookahead))) {
        return false;
    }
    return scan_layer_name_tail(lexer, hyphen ? "-" : "", hyphen ? 1 : 0);
}

static bool scan_layer_name_tail(TSLexer *lexer, char *prefix, unsigned length) {
    char name[13] = {0};
    memcpy(name, prefix, length);
    while (is_name_start(lexer->lookahead) || is_digit(lexer->lookahead) || lexer->lookahead == '-' || lexer->lookahead == '\\') {
        int32_t character;
        if (!scan_name_character(lexer, &character)) return false;
        if (length < sizeof(name) - 1) {
            name[length] = keyword_character(character);
        }
        length++;
    }
    if (length >= sizeof(name)) return true;
    return strcmp(name, "initial") && strcmp(name, "inherit") && strcmp(name, "unset") &&
        strcmp(name, "revert") && strcmp(name, "revert-layer") && strcmp(name, "revert-rule");
}

static bool scan_name_character(TSLexer *lexer, int32_t *character) {
    *character = lexer->lookahead;
    if (*character == '\\') return scan_decoded_escape(lexer, character);
    advance(lexer);
    return true;
}

static bool scan_component_gap(TSLexer *lexer, bool *whitespace) {
    for (;;) {
        if (is_css_whitespace(lexer->lookahead)) {
            *whitespace = true;
            advance(lexer);
        } else if (lexer->lookahead == '/') {
            if (!scan_separator_comment(lexer)) return false;
        } else {
            return true;
        }
    }
}

static bool can_scan_rule_gap(TSLexer *lexer, const bool *valid_symbols) {
    bool slash_value = valid_symbols[CUSTOM_NETWORK_URL];
    return valid_symbols[AT_RULE_SLASH] || (slash_value && lexer->lookahead == '/') ||
        (is_unicode_whitespace(lexer->lookahead) && (slash_value || valid_symbols[DESCENDANT_OP] ||
        valid_symbols[OPERATOR_GAP] || valid_symbols[VALUE_DOT] || valid_symbols[VALUE_AMPERSAND] || valid_symbols[VALUE_ASTERISK]));
}

static bool scan_rule_gap(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols) {
    bool whitespace = skip_rule_whitespace(lexer, valid_symbols);
    lexer->mark_end(lexer);
    bool value_prefix = !(whitespace && valid_symbols[DESCENDANT_OP]);
    if (value_prefix && lexer->lookahead == '.' && valid_symbols[VALUE_DOT]) return scan_value_dot(lexer, valid_symbols[INVALID_VALUE_DOT]);
    if (value_prefix && lexer->lookahead == '&' && valid_symbols[VALUE_AMPERSAND]) return scan_value_selector_prefix(scanner, lexer, VALUE_AMPERSAND, valid_symbols);
    if (value_prefix && lexer->lookahead == '*' && valid_symbols[VALUE_ASTERISK]) return scan_value_selector_prefix(scanner, lexer, VALUE_ASTERISK, valid_symbols);
    if (lexer->lookahead == '/') return scan_value_or_rule_slash(lexer, valid_symbols, whitespace);
    return whitespace && (valid_symbols[DESCENDANT_OP] || valid_symbols[OPERATOR_GAP]) &&
        scan_descendant_operator(lexer, valid_symbols[DESCENDANT_OP], valid_symbols[OPERATOR_GAP]);
}

static bool scan_value_or_rule_slash(TSLexer *lexer, const bool *valid_symbols, bool whitespace) {
    advance(lexer);
    if (lexer->lookahead == '/' && valid_symbols[CUSTOM_NETWORK_URL]) {
        advance(lexer);
        lexer->result_symbol = CUSTOM_NETWORK_URL;
        return scan_custom_network_url(lexer);
    }
    return valid_symbols[AT_RULE_SLASH] &&
        scan_at_rule_slash_tail(lexer, valid_symbols, whitespace && valid_symbols[DESCENDANT_OP]);
}

static bool is_custom_slash_delimiter(int32_t character) {
    return character == ';' || character == '}' || character == '{' || character == ',';
}

static bool can_scan_value_join(TSLexer *lexer, const bool *valid_symbols) {
    return valid_symbols[VALUE_NUMBER_END] || (valid_symbols[VALUE_CALL_START] && lexer->lookahead == '(') ||
        (valid_symbols[VALUE_UNIT_START] && is_unit_character(lexer->lookahead));
}

static bool scan_value_join(TSLexer *lexer, const bool *valid_symbols) {
    lexer->mark_end(lexer);
    if (valid_symbols[VALUE_CALL_START] && lexer->lookahead == '(') {
        lexer->result_symbol = VALUE_CALL_START;
        return true;
    }
    if (!is_unit_character(lexer->lookahead)) {
        lexer->result_symbol = VALUE_NUMBER_END;
        return valid_symbols[VALUE_NUMBER_END];
    }
    if (lexer->lookahead == '%') {
        lexer->result_symbol = VALUE_UNIT_START;
        return valid_symbols[VALUE_UNIT_START];
    }
    unsigned length = 0;
    bool url_name = true;
    while (is_unit_character(lexer->lookahead)) {
        url_name = url_name && length < 3 && keyword_character(lexer->lookahead) == "url"[length];
        length++;
        advance(lexer);
    }
    bool continuation = scan_plain_value_tail(lexer);
    if (!continuation && url_name && length == 3 && lexer->lookahead == '(') continuation = scan_unquoted_url_tail(lexer);
    lexer->result_symbol = continuation
        ? VALUE_NUMBER_END : VALUE_UNIT_START;
    return valid_symbols[lexer->result_symbol];
}

static bool can_scan_initial_declaration(const bool *valid_symbols) {
    return valid_symbols[DECLARATION_VALUE_START] ||
        (valid_symbols[DECLARATION_CONTINUATION] && valid_symbols[DECLARATION_BOUNDARY] && !valid_symbols[DECLARATION_TERMINATOR_GAP]);
}

static bool scan_initial_declaration_component(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols) {
    lexer->mark_end(lexer);
    if (valid_symbols[DECLARATION_VALUE_START]) {
        scan_value_start_gap(lexer);
        lexer->result_symbol = DECLARATION_VALUE_START;
        return true;
    }
    TSLexerPosition start;
    lexer->get_position(lexer, &start);
    bool newline = false;
    bool arithmetic = false;
    bool consumed_prefix = false;
    DeclarationGap gap = scan_declaration_gap(lexer, &newline, &arithmetic, &consumed_prefix, NO_HASH_GAP, false, valid_symbols[CUSTOM_PROPERTY_BLOCK_START]);
    if (scan_custom_property_block_start(lexer, valid_symbols, gap, consumed_prefix)) return true;
    bool component = gap == DECLARATION_COMPONENT && !consumed_prefix;
    bool boundary = false;
    if (component && !valid_symbols[CUSTOM_PROPERTY_BLOCK_START] &&
        (lexer->lookahead == '>' || lexer->lookahead == '@' || (lexer->lookahead == ':' && newline))) {
        boundary = !can_continue_declaration(scanner, lexer, start.bytes, true);
    }
    lexer->result_symbol = boundary ? DECLARATION_BOUNDARY : DECLARATION_CONTINUATION;
    return true;
}

static bool scan_declaration_continuation(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols) {
    TSLexerPosition start;
    lexer->get_position(lexer, &start);
    lexer->mark_end(lexer);
    return scan_declaration_continuation_from(scanner, lexer, valid_symbols, start, false);
}

// code-gauge-allow functionCognitiveComplexity -- Declaration probes share cursor restoration and memo state; splitting them would scatter those invariants.
// code-gauge-allow functionNcss -- Cursor restoration and memo decisions remain together in the existing declaration probe.
static bool scan_declaration_continuation_from(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols, TSLexerPosition start, bool after_slash) {
    bool terminator_only = !valid_symbols[DECLARATION_CONTINUATION] && !valid_symbols[DECLARATION_OPERATOR_GAP] &&
        !valid_symbols[DECLARATION_BOUNDARY] && !valid_symbols[DECLARATION_OPERAND_GAP] && !valid_symbols[HASH_TAIL_GAP] && !valid_symbols[DECLARATION_COMMA_GAP];
    lexer->result_symbol = valid_symbols[DECLARATION_OPERAND_GAP] ? DECLARATION_OPERAND_GAP : DECLARATION_CONTINUATION;
    bool newline = false;
    bool arithmetic = false;
    bool consumed_prefix = false;
    HashGapContext hash_context = declaration_hash_context(valid_symbols);
    DeclarationGap gap = scan_declaration_gap(lexer, &newline, &arithmetic, &consumed_prefix, hash_context, after_slash, valid_symbols[CUSTOM_PROPERTY_BLOCK_START]);
    if (scan_custom_property_block_start(lexer, valid_symbols, gap, consumed_prefix)) return true;
    if (terminator_only) {
        lexer->result_symbol = DECLARATION_TERMINATOR_GAP;
        return true;
    }
    if (gap == DECLARATION_HASH_TAIL) {
        lexer->result_symbol = HASH_TAIL_GAP;
        return valid_symbols[HASH_TAIL_GAP];
    }
    if (gap == DECLARATION_PREFIX || gap == DECLARATION_UNTERMINATED_COMMENT) {
        lexer->result_symbol = declaration_prefix_token(gap, valid_symbols, arithmetic, lexer->result_symbol);
        return valid_symbols[lexer->result_symbol];
    }
    TSSymbol delimiter = declaration_delimiter_token(lexer);
    if (!consumed_prefix && delimiter) {
        lexer->result_symbol = delimiter;
        return valid_symbols[delimiter];
    }
    TSLexerPosition component;
    lexer->get_position(lexer, &component);
    newline |= component.row != start.row;
    bool operand_operator = consumed_prefix && arithmetic;
    if (!consumed_prefix && is_unicode_whitespace(lexer->lookahead) && !is_regex_whitespace(lexer->lookahead)) {
        consumed_prefix = true;
        arithmetic = scan_unicode_value_gap(lexer, &newline);
    }
    bool selector_prefix = !consumed_prefix && is_selector_prefix(lexer->lookahead);
    bool plus_operand = !consumed_prefix && valid_symbols[DECLARATION_OPERAND_GAP] && lexer->lookahead == '+';
    if (!consumed_prefix && (valid_symbols[DECLARATION_OPERATOR_GAP] || plus_operand)) {
        arithmetic = scan_arithmetic_prefix(lexer);
        if (plus_operand) selector_prefix = arithmetic;
    }
    if (arithmetic && valid_symbols[DECLARATION_OPERATOR_GAP] &&
        (!valid_symbols[DECLARATION_OPERAND_GAP] || operand_operator)) {
        lexer->result_symbol = DECLARATION_OPERATOR_GAP;
        selector_prefix = false;
    } else if (!valid_symbols[DECLARATION_CONTINUATION] && !valid_symbols[DECLARATION_BOUNDARY] && !valid_symbols[DECLARATION_OPERAND_GAP]) {
        return false;
    }
    if (valid_symbols[CUSTOM_PROPERTY_BLOCK_START] || (!newline && !selector_prefix)) return valid_symbols[lexer->result_symbol];
    if (!can_continue_declaration(scanner, lexer, start.bytes, false)) lexer->result_symbol = DECLARATION_BOUNDARY;
    return valid_symbols[lexer->result_symbol];
}

static TSSymbol declaration_prefix_token(DeclarationGap gap, const bool *valid_symbols, bool arithmetic, TSSymbol current) {
    if (gap == DECLARATION_UNTERMINATED_COMMENT && valid_symbols[CUSTOM_PROPERTY_BLOCK_START]) return DECLARATION_CONTINUATION;
    if (arithmetic && !valid_symbols[DECLARATION_OPERAND_GAP] && valid_symbols[DECLARATION_OPERATOR_GAP]) return DECLARATION_OPERATOR_GAP;
    return current;
}

static bool can_continue_declaration(Scanner *scanner, TSLexer *lexer, uint32_t start, bool initial) {
    Memo *memo = find_probe(scanner, start);
    return memo ? memo->result : probe_selector_boundary(scanner, lexer, start, initial);
}

static bool scan_custom_property_block_start(TSLexer *lexer, const bool *valid_symbols, DeclarationGap gap, bool consumed_prefix) {
    if (gap != DECLARATION_COMPONENT || consumed_prefix || lexer->lookahead != '{' || !valid_symbols[CUSTOM_PROPERTY_BLOCK_START]) return false;
    lexer->result_symbol = CUSTOM_PROPERTY_BLOCK_START;
    return true;
}

static TSSymbol declaration_delimiter_token(TSLexer *lexer) {
    if (lexer->lookahead == ',') return DECLARATION_COMMA_GAP;
    return lexer->lookahead == ';' || lexer->lookahead == '}' || is_eof(lexer) ? DECLARATION_TERMINATOR_GAP : 0;
}

static HashGapContext declaration_hash_context(const bool *valid_symbols) {
    if (valid_symbols[HASH_TAIL_GAP]) return HASH_GAP_START;
    return valid_symbols[HASH_SLASH_TAIL] ? HASH_GAP_TAIL : NO_HASH_GAP;
}

static Memo *find_probe(Scanner *scanner, uint32_t byte) {
    if (!scanner->capacity || scanner->active_origin == NO_PROBE_ORIGIN) return NULL;
    Memo *memo = memo_slot(scanner, byte);
    return memo->used && memo->origin == scanner->active_origin ? memo : NULL;
}

static bool scan_arithmetic_prefix(TSLexer *lexer) {
    if (lexer->lookahead == '*' || lexer->lookahead == '/') return true;
    int32_t sign = lexer->lookahead;
    if (sign != '+' && sign != '-') return false;
    advance(lexer);
    if (sign == '-' && (is_name_start(lexer->lookahead) || lexer->lookahead == '-' || lexer->lookahead == '\\')) return false;
    if (sign == '-' && lexer->lookahead == '/') {
        advance(lexer);
        return !scan_plain_slash_prefix(lexer);
    }
    if (lexer->lookahead == '.') advance(lexer);
    return !is_digit(lexer->lookahead);
}

static bool scan_unicode_value_gap(TSLexer *lexer, bool *newline) {
    bool line_break = false;
    do {
        line_break |= lexer->lookahead == '\n' || lexer->lookahead == '\r' || lexer->lookahead == '\f';
        advance(lexer);
    } while (is_unicode_whitespace(lexer->lookahead));
    bool arithmetic = lexer->lookahead == '*';
    *newline |= arithmetic && line_break;
    return arithmetic;
}

// code-gauge-allow functionCognitiveComplexity -- Gap transitions update coupled cursor and token context in one pass.
// code-gauge-allow functionNcss -- The existing gap loop keeps its cursor transitions together.
// code-gauge-allow functionParameterCount -- Gap detection reports independent cursor facts to callers with different token sets.
static DeclarationGap scan_declaration_gap(TSLexer *lexer, bool *newline, bool *arithmetic, bool *consumed_prefix, HashGapContext hash_context, bool after_slash, bool custom) {
    DeclarationGap initial = after_slash ? scan_declaration_slash_tail(lexer, arithmetic, hash_context, false, custom) : DECLARATION_EXTRA;
    if (initial != DECLARATION_EXTRA) return initial;
    bool extra = after_slash;
    bool defer_hash = false;
    bool hash_tail_adjacent = hash_context != NO_HASH_GAP;
    for (;;) {
        if (is_regex_whitespace(lexer->lookahead)) {
            hash_tail_adjacent = false;
            defer_hash = false;
            *newline |= lexer->lookahead == '\n' || lexer->lookahead == '\r' || lexer->lookahead == '\f';
            advance(lexer);
            continue;
        }
        if (lexer->lookahead == '/') {
            if (extra && hash_context == HASH_GAP_START && hash_tail_adjacent) defer_hash = true;
            advance(lexer);
            DeclarationGap slash = scan_declaration_slash_tail(lexer, arithmetic, hash_context, defer_hash, custom);
            if (slash != DECLARATION_EXTRA) return slash;
            extra = true;
            hash_tail_adjacent = hash_context != NO_HASH_GAP;
            continue;
        }
        if (!is_html_marker_prefix(lexer->lookahead)) {
            return defer_hash && !declaration_delimiter_token(lexer) ? DECLARATION_HASH_TAIL : DECLARATION_COMPONENT;
        }
        *consumed_prefix = true;
        if (!scan_declaration_marker(lexer, arithmetic)) return defer_hash ? DECLARATION_HASH_TAIL : DECLARATION_COMPONENT;
        if (hash_context == HASH_GAP_TAIL) return DECLARATION_HASH_TAIL;
        *consumed_prefix = false;
        extra = true;
        hash_tail_adjacent = hash_context != NO_HASH_GAP;
    }
}

static bool scan_declaration_marker(TSLexer *lexer, bool *arithmetic) {
    const char *tail = "<!--";
    if (lexer->lookahead == '-') {
        *arithmetic = scan_arithmetic_prefix(lexer);
        tail = "->";
    }
    for (; *tail; tail++) {
        if (lexer->lookahead != *tail) return false;
        advance(lexer);
    }
    return true;
}

// code-gauge-allow functionCognitiveComplexity -- Comment and URL classification consume the same slash prefix and must run in order.
static DeclarationGap scan_declaration_slash_tail(TSLexer *lexer, bool *arithmetic, HashGapContext context, bool defer_hash, bool custom) {
    if ((context == HASH_GAP_TAIL && lexer->lookahead == '*') || (defer_hash && lexer->lookahead != '*')) {
        return DECLARATION_HASH_TAIL;
    }
    if (lexer->lookahead == '*') {
        bool comment = scan_comment_body(lexer);
        *arithmetic = !comment;
        return comment ? DECLARATION_EXTRA : DECLARATION_UNTERMINATED_COMMENT;
    }
    bool line_comment = lexer->lookahead == '/';
    if (custom) {
        if (line_comment) advance(lexer);
        bool adjacent = !is_css_whitespace(lexer->lookahead);
        if (!line_comment && scan_custom_declaration_slash(lexer, adjacent)) return DECLARATION_PREFIX;
        if (adjacent && (line_comment ? scan_network_authority(lexer) : scan_plain_slash_prefix(lexer))) return DECLARATION_PREFIX;
    } else if (scan_plain_slash_prefix(lexer) && (!line_comment || scan_plain_slash_tail(lexer))) {
        return DECLARATION_PREFIX;
    }
    if (!line_comment) {
        *arithmetic = true;
        return DECLARATION_PREFIX;
    }
    skip_line_comment(lexer);
    return DECLARATION_EXTRA;
}

static bool scan_custom_declaration_slash(TSLexer *lexer, bool adjacent) {
    if (adjacent && is_custom_slash_delimiter(lexer->lookahead)) return true;
    while (true) {
        while (is_css_whitespace(lexer->lookahead)) advance(lexer);
        if (lexer->lookahead != '/') return lexer->lookahead == '!';
        advance(lexer);
        if (lexer->lookahead != '*' || !scan_comment_body(lexer)) return false;
    }
}

static bool scan_value_dot(TSLexer *lexer, bool allow_invalid) {
    advance(lexer);
    lexer->mark_end(lexer);
    if (is_digit(lexer->lookahead)) return false;
    lexer->result_symbol = VALUE_DOT;
    if (!allow_invalid) return true;
    while (is_name_character(lexer->lookahead) || lexer->lookahead == '\\') {
        if (lexer->lookahead == '\\') {
            if (!scan_escape(lexer)) return true;
        } else {
            advance(lexer);
        }
    }
    return !scan_dot_following_gap(lexer) || lexer->lookahead != '{';
}

static bool scan_value_selector_prefix(Scanner *scanner, TSLexer *lexer, TSSymbol symbol, const bool *valid_symbols) {
    bool guard_rule = valid_symbols[INVALID_VALUE_DOT];
    bool binary_allowed = symbol == VALUE_ASTERISK && valid_symbols[BINARY_ASTERISK];
    TSLexerPosition position;
    lexer->get_position(lexer, &position);
    advance(lexer);
    // Outside values, a name right after `*` is a legacy star-prefixed property such as `*zoom`, which the internal
    // lexer tokenizes.
    if (symbol == VALUE_ASTERISK && !guard_rule && valid_symbols[RECOVERY_IDENTIFIER] && (is_name_start(lexer->lookahead) || lexer->lookahead == '-')) return false;
    lexer->mark_end(lexer);
    lexer->result_symbol = symbol;
    if (!guard_rule) return true;
    Memo *memo = find_probe(scanner, position.bytes);
    bool result = memo ? memo->result : probe_selector_boundary(scanner, lexer, position.bytes, binary_allowed);
    lexer->result_symbol = result ? symbol : BINARY_ASTERISK;
    return result || binary_allowed;
}

// code-gauge-allow functionCognitiveComplexity -- Selector probes share memo and brace-depth state; splitting them would scatter those invariants.
// code-gauge-allow functionNcss -- Memo and brace-depth transitions remain together in the existing selector probe.
static bool probe_selector_boundary(Scanner *scanner, TSLexer *lexer, uint32_t byte, bool witness) {
    unsigned depth = 0;
    ProbeContext context = PROBE_GAP;
    scanner->prefix_count = 0;
    scanner->pending = SIZE_MAX;
    scanner->probe_origin = byte;
    record_probe_prefix(scanner, byte, 0);
    while (!is_eof(lexer)) {
        int32_t character = lexer->lookahead;
        bool cursor = is_probe_cursor(context, character);
        TSLexerPosition position;
        if (cursor) lexer->get_position(lexer, &position);
        ProbeContext memo_context = is_plain_value_character(character) ? context : PROBE_GAP;
        bool stop = false;
        bool component = scan_probe_component(lexer, &stop, &context, &memo_context);
        if (cursor && memo_context == PROBE_GAP) record_probe_prefix(scanner, position.bytes, depth);
        if (component) {
            if (stop) return remember_probe(scanner, true, UINT_MAX, witness);
            continue;
        }
        switch (lexer->lookahead) {
            case '(': case '[': depth++; break;
            case ')': case ']':
                if (!depth) return remember_probe(scanner, true, UINT_MAX, witness);
                finish_probe_level(scanner, depth);
                depth--;
                break;
            case ';': case '}':
                if (!depth) return remember_probe(scanner, true, UINT_MAX, witness);
                finish_probe_level(scanner, depth);
                break;
            case '{': return remember_probe(scanner, depth != 0, depth, witness);
            default: break;
        }
        context = probe_character_context(context, character);
        advance(lexer);
    }
    return remember_probe(scanner, true, UINT_MAX, witness);
}

static bool remember_probe(Scanner *scanner, bool result, unsigned brace_depth, bool witness) {
    if (!result && !witness) return false;
    while (scanner->pending != SIZE_MAX) {
        ProbePrefix *prefix = &scanner->prefixes[scanner->pending];
        prefix->result = prefix->depth < brace_depth;
        scanner->pending = prefix->previous;
    }
    scanner->active_origin = scanner->probe_origin;
    for (size_t i = 0; i < scanner->prefix_count; i++) {
        ProbePrefix prefix = scanner->prefixes[i];
        if (scanner->count * 2 >= scanner->capacity) grow_memo(scanner);
        Memo *memo = memo_slot(scanner, prefix.byte);
        if (!memo->used) scanner->count++;
        *memo = (Memo) {prefix.byte, scanner->active_origin, true, prefix.result};
    }
    return result;
}

static void finish_probe_level(Scanner *scanner, unsigned depth) {
    while (scanner->pending != SIZE_MAX && scanner->prefixes[scanner->pending].depth == depth) {
        ProbePrefix *prefix = &scanner->prefixes[scanner->pending];
        prefix->result = true;
        scanner->pending = prefix->previous;
    }
}

static void record_probe_prefix(Scanner *scanner, uint32_t byte, unsigned depth) {
    if (scanner->prefix_count == scanner->prefix_capacity) {
        scanner->prefix_capacity = scanner->prefix_capacity ? scanner->prefix_capacity * 2 : 64;
        scanner->prefixes = ts_realloc(scanner->prefixes, scanner->prefix_capacity * sizeof(ProbePrefix));
    }
    scanner->prefixes[scanner->prefix_count] = (ProbePrefix) {byte, depth, scanner->pending, false};
    scanner->pending = scanner->prefix_count++;
}

static Memo *memo_slot(Scanner *scanner, uint32_t byte) {
    size_t index = (byte * UINT32_C(2654435761)) & (scanner->capacity - 1);
    while (scanner->memo[index].used && scanner->memo[index].byte != byte) index = (index + 1) & (scanner->capacity - 1);
    return &scanner->memo[index];
}

static void grow_memo(Scanner *scanner) {
    Memo *old = scanner->memo;
    size_t old_capacity = scanner->capacity;
    scanner->capacity = old_capacity ? old_capacity * 2 : 64;
    scanner->memo = ts_calloc(scanner->capacity, sizeof(Memo));
    for (size_t i = 0; i < old_capacity; i++) {
        if (old[i].used) *memo_slot(scanner, old[i].byte) = old[i];
    }
    ts_free(old);
}

static bool scan_dot_following_gap(TSLexer *lexer) {
    while (is_unicode_whitespace(lexer->lookahead) || lexer->lookahead == '/') {
        if (lexer->lookahead != '/') {
            advance(lexer);
            continue;
        }
        advance(lexer);
        bool block = lexer->lookahead == '*';
        if (!scan_comment_body(lexer)) {
            if (block && is_eof(lexer)) {
                lexer->mark_end(lexer);
                lexer->result_symbol = INVALID_VALUE_DOT;
            }
            return false;
        }
    }
    return true;
}

// A run of two or more slashes attached to a hash is delimiter components rather than a line comment, as it is inside
// a plain value, but the run ends before a possible `/*` comment.
static bool scan_hash_slash_tail(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols) {
    TSLexerPosition start;
    lexer->get_position(lexer, &start);
    lexer->mark_end(lexer);
    advance(lexer);
    if (lexer->lookahead == '/') {
        lexer->mark_end(lexer);
        while (lexer->lookahead == '/') {
            advance(lexer);
            if (lexer->lookahead == '*') break;
            lexer->mark_end(lexer);
        }
        lexer->result_symbol = HASH_SLASH_TAIL;
        return true;
    }
    if (lexer->lookahead == '*' && valid_symbols[HASH_TAIL_GAP]) {
        return scan_declaration_continuation_from(scanner, lexer, valid_symbols, start, true);
    }
    if (lexer->lookahead != '*' && valid_symbols[DECLARATION_OPERATOR_GAP]) {
        lexer->result_symbol = scan_plain_slash_prefix(lexer) ? DECLARATION_CONTINUATION : DECLARATION_OPERATOR_GAP;
        return valid_symbols[lexer->result_symbol];
    }
    bool comment = scan_comment_body(lexer);
    if (!comment && valid_symbols[DECLARATION_OPERATOR_GAP]) {
        lexer->result_symbol = DECLARATION_OPERATOR_GAP;
        return true;
    }
    return comment && valid_symbols[DESCENDANT_OP] &&
        finish_selector_gap(lexer, valid_symbols, true);
}

static bool scan_selector_gap(TSLexer *lexer, const bool *valid_symbols) {
    lexer->mark_end(lexer);
    return finish_selector_gap(lexer, valid_symbols, false);
}

static bool finish_selector_gap(TSLexer *lexer, const bool *valid_symbols, bool comment) {
    bool allow_descendant = valid_symbols[DESCENDANT_OP];
    bool allow_gap = valid_symbols[OPERATOR_GAP];
    bool whitespace = false;
    for (;;) {
        if (is_unicode_whitespace(lexer->lookahead)) {
            whitespace = true;
            advance(lexer);
        } else if (lexer->lookahead == '/') {
            if (!scan_separator_comment(lexer)) {
                return false;
            }
            comment = true;
        } else {
            break;
        }
    }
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

static bool scan_property_colon(TSLexer *lexer) {
    while (is_name_character(lexer->lookahead) || lexer->lookahead == '\\') {
        if (lexer->lookahead != '\\') {
            advance(lexer);
            continue;
        }
        if (!scan_escape(lexer)) {
            return false;
        }
    }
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

static bool scan_separator_comment(TSLexer *lexer) {
    advance(lexer);
    return scan_comment_body(lexer);
}

// code-gauge-allow functionCognitiveComplexity -- Existing slash lookahead distinguishes comments and combinators in order; splitting it only moves these conditions.
static bool scan_at_rule_slash_tail(TSLexer *lexer, const bool *valid_symbols, bool allow_descendant) {
    if (lexer->lookahead == '/' && valid_symbols[RAW_AT_RULE_URL]) {
        lexer->mark_end(lexer);
        advance(lexer);
        lexer->result_symbol = RAW_AT_RULE_URL;
        return scan_raw_at_rule_url(lexer, true);
    }
    if (lexer->lookahead == '*' || lexer->lookahead == '/') {
        if (!allow_descendant || !scan_comment_body(lexer)) {
            return false;
        }
        while (is_unicode_whitespace(lexer->lookahead) || lexer->lookahead == '/') {
            if (lexer->lookahead != '/') {
                advance(lexer);
            } else if (!scan_separator_comment(lexer)) {
                return false;
            }
        }
        lexer->result_symbol = valid_symbols[COMBINATOR_GAP] && scan_explicit_combinator(lexer) ? COMBINATOR_GAP : DESCENDANT_OP;
        return true;
    }
    lexer->mark_end(lexer);
    lexer->result_symbol = AT_RULE_SLASH;
    return true;
}

static bool scan_raw_at_rule_url(TSLexer *lexer, bool emit_token) {
    bool has_content = false;
    bool comment = lexer->lookahead == '*';
    while (!comment && !is_eof(lexer) && is_at_rule_url_character(lexer->lookahead)) {
        bool slash = lexer->lookahead == '/';
        if (slash && emit_token) lexer->mark_end(lexer);
        advance(lexer);
        comment = slash && lexer->lookahead == '*';
        if (!comment) has_content = true;
    }
    if (comment) {
        if (!emit_token) return scan_comment_body(lexer);
        if (!has_content) lexer->result_symbol = AT_RULE_SLASH;
        return true;
    }
    if (emit_token) lexer->mark_end(lexer);
    return has_content;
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

