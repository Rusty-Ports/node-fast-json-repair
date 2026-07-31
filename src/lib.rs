#![deny(clippy::all)]

use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::str::Chars;

#[derive(Debug, Clone, PartialEq)]
enum Token {
    LeftBrace,
    RightBrace,
    LeftBracket,
    RightBracket,
    Comma,
    Colon,
    String(String),
    Number(String),
    True,
    False,
    Null,
    Eof,
}

enum JsonValue {
    Null,
    Bool(bool),
    Number(String),
    String(String),
    Array(Vec<JsonValue>),
    Object(Vec<(String, JsonValue)>),
}

struct Lexer<'a> {
    chars: Chars<'a>,
    current_char: Option<char>,
}

impl<'a> Lexer<'a> {
    fn new(input: &'a str) -> Self {
        let mut chars = input.chars();
        let current_char = chars.next();
        Lexer {
            chars,
            current_char,
        }
    }

    #[inline]
    fn advance(&mut self) {
        self.current_char = self.chars.next();
    }

    fn skip_whitespace(&mut self) {
        while let Some(ch) = self.current_char {
            if ch.is_whitespace() {
                self.advance();
            } else {
                break;
            }
        }
    }

    fn read_string(&mut self, quote_char: char) -> String {
        let mut result = String::with_capacity(64);
        self.advance(); // Skip opening quote

        while let Some(ch) = self.current_char {
            if ch == quote_char {
                self.advance(); // Skip closing quote
                break;
            } else if ch == '\\' {
                self.advance();
                if let Some(escaped) = self.current_char {
                    match escaped {
                        'n' => result.push('\n'),
                        'r' => result.push('\r'),
                        't' => result.push('\t'),
                        'b' => result.push('\u{0008}'),
                        'f' => result.push('\u{000C}'),
                        '"' => result.push('"'),
                        '\'' => result.push('\''),
                        '\\' => result.push('\\'),
                        '/' => result.push('/'),
                        'u' => {
                            // Handle unicode escape
                            self.advance();
                            let mut hex = String::with_capacity(4);
                            for _ in 0..4 {
                                if let Some(h) = self.current_char {
                                    if h.is_ascii_hexdigit() {
                                        hex.push(h);
                                        self.advance();
                                    } else {
                                        break;
                                    }
                                } else {
                                    break;
                                }
                            }
                            if hex.len() == 4 {
                                if let Ok(code) = u32::from_str_radix(&hex, 16) {
                                    if (0xd800..=0xdbff).contains(&code) {
                                        let saved_chars = self.chars.clone();
                                        let saved_current = self.current_char;
                                        if self.current_char == Some('\\') {
                                            self.advance();
                                            if self.current_char == Some('u') {
                                                self.advance();
                                                let mut low_hex = String::with_capacity(4);
                                                for _ in 0..4 {
                                                    if let Some(h) = self.current_char {
                                                        if h.is_ascii_hexdigit() {
                                                            low_hex.push(h);
                                                            self.advance();
                                                        }
                                                    }
                                                }
                                                if low_hex.len() == 4 {
                                                    if let Ok(low) =
                                                        u32::from_str_radix(&low_hex, 16)
                                                    {
                                                        if (0xdc00..=0xdfff).contains(&low) {
                                                            let scalar = 0x10000
                                                                + ((code - 0xd800) << 10)
                                                                + (low - 0xdc00);
                                                            if let Some(unicode_char) =
                                                                char::from_u32(scalar)
                                                            {
                                                                result.push(unicode_char);
                                                                continue;
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                        self.chars = saved_chars;
                                        self.current_char = saved_current;
                                    }
                                    if let Some(unicode_char) = char::from_u32(code) {
                                        result.push(unicode_char);
                                    } else {
                                        // Invalid unicode, keep as is
                                        result.push_str("\\u");
                                        result.push_str(&hex);
                                    }
                                } else {
                                    result.push_str("\\u");
                                    result.push_str(&hex);
                                }
                            } else {
                                // Incomplete unicode escape, treat as literal
                                result.push_str("\\u");
                                result.push_str(&hex);
                            }
                            continue; // Don't advance again
                        }
                        _ => {
                            result.push(escaped);
                        }
                    }
                    self.advance();
                } else {
                    // Trailing backslash
                    result.push('\\');
                }
            } else {
                result.push(ch);
                self.advance();
            }
        }

        result
    }

    fn read_unquoted_string(&mut self) -> String {
        let mut result = String::with_capacity(32);

        while let Some(ch) = self.current_char {
            if ch.is_alphanumeric() || ch == '_' || ch == '-' || ch == '.' || ch == '$' {
                result.push(ch);
                self.advance();
            } else if ch == ':' || ch == ',' || ch == '}' || ch == ']' || ch.is_whitespace() {
                break;
            } else {
                result.push(ch);
                self.advance();
            }
        }

        result
    }

    fn read_number(&mut self) -> String {
        let mut result = String::with_capacity(16);

        // Handle negative numbers
        if self.current_char == Some('-') {
            result.push('-');
            self.advance();
        }

        // Read integer part
        while let Some(ch) = self.current_char {
            if ch.is_ascii_digit() {
                result.push(ch);
                self.advance();
            } else {
                break;
            }
        }

        // Handle decimal point
        if self.current_char == Some('.') {
            result.push('.');
            self.advance();

            // Read fractional part
            while let Some(ch) = self.current_char {
                if ch.is_ascii_digit() {
                    result.push(ch);
                    self.advance();
                } else {
                    break;
                }
            }
        }

        // Handle scientific notation
        if let Some(ch) = self.current_char {
            if ch == 'e' || ch == 'E' {
                result.push(ch);
                self.advance();

                if let Some(sign) = self.current_char {
                    if sign == '+' || sign == '-' {
                        result.push(sign);
                        self.advance();
                    }
                }

                while let Some(ch) = self.current_char {
                    if ch.is_ascii_digit() {
                        result.push(ch);
                        self.advance();
                    } else {
                        break;
                    }
                }
            }
        }

        result
    }

    fn next_token(&mut self) -> Token {
        self.skip_whitespace();

        match self.current_char {
            None => Token::Eof,
            Some('{') => {
                self.advance();
                Token::LeftBrace
            }
            Some('}') => {
                self.advance();
                Token::RightBrace
            }
            Some('[') => {
                self.advance();
                Token::LeftBracket
            }
            Some(']') => {
                self.advance();
                Token::RightBracket
            }
            Some(',') => {
                self.advance();
                Token::Comma
            }
            Some(':') => {
                self.advance();
                Token::Colon
            }
            Some('"') => Token::String(self.read_string('"')),
            Some('\'') => Token::String(self.read_string('\'')),
            Some('-') | Some('0'..='9') => Token::Number(self.read_number()),
            Some(_) => {
                // Try to read as unquoted string/keyword
                let word = self.read_unquoted_string();

                match word.as_str() {
                    "true" => Token::True,
                    "false" => Token::False,
                    "null" => Token::Null,
                    "True" => Token::True,   // Python boolean
                    "False" => Token::False, // Python boolean
                    "None" => Token::Null,   // Python None
                    _ => {
                        // Check if it looks like a number
                        if word.chars().all(|c| {
                            c.is_ascii_digit()
                                || c == '.'
                                || c == '-'
                                || c == 'e'
                                || c == 'E'
                                || c == '+'
                        }) {
                            if word.parse::<f64>().is_ok() {
                                Token::Number(word)
                            } else {
                                Token::String(word)
                            }
                        } else {
                            Token::String(word)
                        }
                    }
                }
            }
        }
    }
}

struct Parser<'a> {
    lexer: Lexer<'a>,
    current_token: Token,
    depth: usize,
    max_depth: usize,
}

impl<'a> Parser<'a> {
    fn new(input: &'a str) -> Self {
        let mut lexer = Lexer::new(input);
        let current_token = lexer.next_token();

        Parser {
            lexer,
            current_token,
            depth: 0,
            max_depth: 1000,
        }
    }

    #[inline]
    fn advance(&mut self) {
        self.current_token = self.lexer.next_token();
    }

    fn parse(&mut self) -> std::result::Result<JsonValue, String> {
        self.parse_value()
    }

    fn parse_value(&mut self) -> std::result::Result<JsonValue, String> {
        match &self.current_token {
            Token::LeftBrace => self.parse_object(),
            Token::LeftBracket => self.parse_array(),
            Token::String(s) => {
                let val = JsonValue::String(s.clone());
                self.advance();
                Ok(val)
            }
            Token::Number(n) => {
                let val = n
                    .parse::<f64>()
                    .ok()
                    .filter(|number| number.is_finite())
                    .map(|_| JsonValue::Number(n.clone()))
                    .unwrap_or(JsonValue::Null);
                self.advance();
                Ok(val)
            }
            Token::True => {
                self.advance();
                Ok(JsonValue::Bool(true))
            }
            Token::False => {
                self.advance();
                Ok(JsonValue::Bool(false))
            }
            Token::Null => {
                self.advance();
                Ok(JsonValue::Null)
            }
            Token::Eof => Ok(JsonValue::Null),
            _ => {
                // Unexpected token, try to recover
                self.advance();
                Ok(JsonValue::Null)
            }
        }
    }

    fn parse_object(&mut self) -> std::result::Result<JsonValue, String> {
        self.depth += 1;
        if self.depth > self.max_depth {
            return Err("Maximum nesting depth exceeded".to_string());
        }

        let mut object = Vec::new();
        self.advance(); // consume '{'

        // Skip any leading commas
        while self.current_token == Token::Comma {
            self.advance();
        }

        while self.current_token != Token::RightBrace && self.current_token != Token::Eof {
            // Parse key
            let key = match &self.current_token {
                Token::String(s) => {
                    let k = s.clone();
                    self.advance();
                    k
                }
                Token::Number(number) => {
                    let key = number.clone();
                    self.advance();
                    key
                }
                Token::True => {
                    self.advance();
                    "true".to_string()
                }
                Token::False => {
                    self.advance();
                    "false".to_string()
                }
                Token::Null => {
                    self.advance();
                    "null".to_string()
                }
                Token::RightBrace => break,
                Token::Comma => {
                    self.advance();
                    continue;
                }
                _ => {
                    // Try to recover by treating current token as a string key
                    let k = format!("{:?}", self.current_token);
                    self.advance();
                    k
                }
            };

            // Expect colon
            if self.current_token == Token::Colon {
                self.advance();
            } else if self.current_token != Token::Eof && self.current_token != Token::RightBrace {
                // Missing colon, but continue anyway
            }

            // Parse value
            let value = self.parse_value()?;
            object.push((key, value));

            // Handle comma
            if self.current_token == Token::Comma {
                self.advance();
                // Skip multiple commas
                while self.current_token == Token::Comma {
                    self.advance();
                }
            } else if self.current_token != Token::RightBrace && self.current_token != Token::Eof {
                // Missing comma, but continue if not at end
            }
        }

        // Consume closing brace if present
        if self.current_token == Token::RightBrace {
            self.advance();
        }

        self.depth -= 1;
        Ok(JsonValue::Object(object))
    }

    fn parse_array(&mut self) -> std::result::Result<JsonValue, String> {
        self.depth += 1;
        if self.depth > self.max_depth {
            return Err("Maximum nesting depth exceeded".to_string());
        }

        let mut array = Vec::new();
        self.advance(); // consume '['

        // Skip any leading commas
        while self.current_token == Token::Comma {
            self.advance();
        }

        while self.current_token != Token::RightBracket && self.current_token != Token::Eof {
            if self.current_token == Token::Comma {
                self.advance();
                continue;
            }

            let value = self.parse_value()?;
            array.push(value);

            // Handle comma
            if self.current_token == Token::Comma {
                self.advance();
                // Skip multiple commas
                while self.current_token == Token::Comma {
                    self.advance();
                }
            } else if self.current_token != Token::RightBracket && self.current_token != Token::Eof
            {
                // Missing comma, but continue if not at end
            }
        }

        // Consume closing bracket if present
        if self.current_token == Token::RightBracket {
            self.advance();
        }

        self.depth -= 1;
        Ok(JsonValue::Array(array))
    }
}

#[inline]
fn push_hex_escape(result: &mut String, unit: u16) {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    result.push_str("\\u");
    result.push(HEX[((unit >> 12) & 0xf) as usize] as char);
    result.push(HEX[((unit >> 8) & 0xf) as usize] as char);
    result.push(HEX[((unit >> 4) & 0xf) as usize] as char);
    result.push(HEX[(unit & 0xf) as usize] as char);
}

#[inline]
fn escape_string_into(result: &mut String, s: &str, ensure_ascii: bool) {
    for ch in s.chars() {
        match ch {
            '"' => result.push_str("\\\""),
            '\\' => result.push_str("\\\\"),
            '\n' => result.push_str("\\n"),
            '\r' => result.push_str("\\r"),
            '\t' => result.push_str("\\t"),
            '\u{0008}' => result.push_str("\\b"),
            '\u{000C}' => result.push_str("\\f"),
            c if ensure_ascii && !c.is_ascii() => {
                for unit in c.encode_utf16(&mut [0; 2]) {
                    push_hex_escape(result, *unit);
                }
            }
            c if c.is_control() => {
                push_hex_escape(result, c as u16);
            }
            c => result.push(c),
        }
    }
}

#[inline]
fn push_indent(result: &mut String, width: usize) {
    for _ in 0..width {
        result.push(' ');
    }
}

fn format_json_value_into(
    result: &mut String,
    value: &JsonValue,
    ensure_ascii: bool,
    indent: usize,
    current_indent: usize,
) {
    match value {
        JsonValue::Null => result.push_str("null"),
        JsonValue::Bool(true) => result.push_str("true"),
        JsonValue::Bool(false) => result.push_str("false"),
        JsonValue::Number(number) => result.push_str(number),
        JsonValue::String(s) => {
            result.push('"');
            escape_string_into(result, s, ensure_ascii);
            result.push('"');
        }
        JsonValue::Array(arr) => {
            if arr.is_empty() {
                result.push_str("[]");
            } else if indent > 0 {
                result.push_str("[\n");
                let inner_indent = current_indent + indent;
                for (i, item) in arr.iter().enumerate() {
                    push_indent(result, inner_indent);
                    format_json_value_into(result, item, ensure_ascii, indent, inner_indent);
                    if i < arr.len() - 1 {
                        result.push(',');
                    }
                    result.push('\n');
                }
                push_indent(result, current_indent);
                result.push(']');
            } else {
                result.push('[');
                for (index, item) in arr.iter().enumerate() {
                    if index > 0 {
                        result.push(',');
                    }
                    format_json_value_into(result, item, ensure_ascii, 0, 0);
                }
                result.push(']');
            }
        }
        JsonValue::Object(obj) => {
            if obj.is_empty() {
                result.push_str("{}");
            } else if indent > 0 {
                result.push_str("{\n");
                let inner_indent = current_indent + indent;

                for (index, (key, value)) in obj.iter().enumerate() {
                    push_indent(result, inner_indent);
                    result.push('"');
                    escape_string_into(result, key, ensure_ascii);
                    result.push('"');
                    result.push_str(": ");
                    format_json_value_into(result, value, ensure_ascii, indent, inner_indent);
                    if index < obj.len() - 1 {
                        result.push(',');
                    }
                    result.push('\n');
                }
                push_indent(result, current_indent);
                result.push('}');
            } else {
                result.push('{');
                for (index, (key, value)) in obj.iter().enumerate() {
                    if index > 0 {
                        result.push(',');
                    }
                    result.push('"');
                    escape_string_into(result, key, ensure_ascii);
                    result.push_str("\":");
                    format_json_value_into(result, value, ensure_ascii, 0, 0);
                }
                result.push('}');
            }
        }
    }
}

#[napi]
pub fn repair_json_rust(json_string: String, ensure_ascii: bool, indent: u32) -> Result<String> {
    // Try to parse and repair the JSON
    let mut parser = Parser::new(&json_string);

    match parser.parse() {
        Ok(value) => {
            let mut formatted = String::with_capacity(json_string.len() + 16);
            format_json_value_into(&mut formatted, &value, ensure_ascii, indent as usize, 0);
            Ok(formatted)
        }
        Err(_) => {
            // If parsing completely fails, return null
            Ok("null".to_string())
        }
    }
}
