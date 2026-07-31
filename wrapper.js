const { repairJsonRust } = require('./index.js');

/** Validate strict JSON without allocating the parsed object graph. */
function isStrictJSON(input) {
  let index = 0;

  function skipWhitespace() {
    while (index < input.length) {
      const character = input.charCodeAt(index);
      if (character === 0x20 || character === 0x09 || character === 0x0a || character === 0x0d) {
        index += 1;
      } else {
        break;
      }
    }
  }

  function parseString() {
    if (input.charCodeAt(index) !== 0x22) {
      return false;
    }
    index += 1;

    while (index < input.length) {
      const character = input.charCodeAt(index);
      if (character === 0x22) {
        index += 1;
        return true;
      }
      if (character < 0x20) {
        return false;
      }
      if (character !== 0x5c) {
        index += 1;
        continue;
      }

      index += 1;
      if (index >= input.length) {
        return false;
      }
      const escaped = input.charCodeAt(index);
      if (escaped === 0x75) { // u
        for (let count = 0; count < 4; count += 1) {
          index += 1;
          if (index >= input.length) {
            return false;
          }
          const hex = input.charCodeAt(index);
          const isHex =
            (hex >= 0x30 && hex <= 0x39) ||
            (hex >= 0x41 && hex <= 0x46) ||
            (hex >= 0x61 && hex <= 0x66);
          if (!isHex) {
            return false;
          }
        }
        index += 1;
      } else if (
        escaped === 0x22 || escaped === 0x5c || escaped === 0x2f ||
        escaped === 0x62 || escaped === 0x66 || escaped === 0x6e ||
        escaped === 0x72 || escaped === 0x74
      ) {
        index += 1;
      } else {
        return false;
      }
    }

    return false;
  }

  function parseNumber() {
    if (input.charCodeAt(index) === 0x2d) {
      index += 1;
    }
    if (index >= input.length) {
      return false;
    }

    let character = input.charCodeAt(index);
    if (character === 0x30) {
      index += 1;
    } else if (character >= 0x31 && character <= 0x39) {
      do {
        index += 1;
        character = input.charCodeAt(index);
      } while (character >= 0x30 && character <= 0x39);
    } else {
      return false;
    }

    if (input.charCodeAt(index) === 0x2e) {
      index += 1;
      character = input.charCodeAt(index);
      if (character < 0x30 || character > 0x39) {
        return false;
      }
      do {
        index += 1;
        character = input.charCodeAt(index);
      } while (character >= 0x30 && character <= 0x39);
    }

    character = input.charCodeAt(index);
    if (character === 0x45 || character === 0x65) {
      index += 1;
      character = input.charCodeAt(index);
      if (character === 0x2b || character === 0x2d) {
        index += 1;
        character = input.charCodeAt(index);
      }
      if (character < 0x30 || character > 0x39) {
        return false;
      }
      do {
        index += 1;
        character = input.charCodeAt(index);
      } while (character >= 0x30 && character <= 0x39);
    }

    return true;
  }

  function parseKeyword(keyword) {
    if (!input.startsWith(keyword, index)) {
      return false;
    }
    index += keyword.length;
    return true;
  }

  function parseArray() {
    index += 1;
    skipWhitespace();
    if (input.charCodeAt(index) === 0x5d) {
      index += 1;
      return true;
    }

    while (parseValue()) {
      skipWhitespace();
      const character = input.charCodeAt(index);
      if (character === 0x5d) {
        index += 1;
        return true;
      }
      if (character !== 0x2c) {
        return false;
      }
      index += 1;
      skipWhitespace();
    }
    return false;
  }

  function parseObject() {
    index += 1;
    skipWhitespace();
    if (input.charCodeAt(index) === 0x7d) {
      index += 1;
      return true;
    }

    while (parseString()) {
      skipWhitespace();
      if (input.charCodeAt(index) !== 0x3a) {
        return false;
      }
      index += 1;
      if (!parseValue()) {
        return false;
      }
      skipWhitespace();
      const character = input.charCodeAt(index);
      if (character === 0x7d) {
        index += 1;
        return true;
      }
      if (character !== 0x2c) {
        return false;
      }
      index += 1;
      skipWhitespace();
    }
    return false;
  }

  function parseValue() {
    skipWhitespace();
    const character = input.charCodeAt(index);
    if (character === 0x22) return parseString();
    if (character === 0x7b) return parseObject();
    if (character === 0x5b) return parseArray();
    if (character === 0x74) return parseKeyword('true');
    if (character === 0x66) return parseKeyword('false');
    if (character === 0x6e) return parseKeyword('null');
    if (character === 0x2d || (character >= 0x30 && character <= 0x39)) {
      return parseNumber();
    }
    return false;
  }

  if (!parseValue()) {
    return false;
  }
  skipWhitespace();
  return index === input.length;
}

/**
 * Repair invalid JSON string and return either the repaired JSON string or parsed object.
 * 
 * @param {string} jsonString - The potentially invalid JSON string to repair
 * @param {Object} options - Options for repair
 * @param {boolean} [options.returnObjects=false] - If true, return the parsed JavaScript object instead of JSON string
 * @param {boolean} [options.skipJsonLoads=false] - If true, skip initial validation with JSON.parse
 * @param {boolean} [options.ensureAscii=true] - If true, escape non-ASCII characters in output
 * @param {number|null} [options.indent=null] - Number of spaces for indentation (null preserves already-valid input)
 * @returns {string|any} Either the repaired JSON string or parsed JavaScript object (if returnObjects=true)
 */
function repairJSON(jsonString, options = {}) {
  const {
    returnObjects = false,
    skipJsonLoads = false,
    ensureAscii = true,
    indent = null,
  } = options;

  if (typeof jsonString !== 'string') {
    throw new TypeError(`Expected string, got ${typeof jsonString}`);
  }

  if (!jsonString.trim()) {
    if (returnObjects) {
      return null;
    }
    return 'null';
  }

  // Fast path: validate without allocating an object graph and preserve the input.
  if (!skipJsonLoads && !ensureAscii) {
    let valid = false;
    try {
      valid = isStrictJSON(jsonString);
    } catch (error) {
      // Deeply nested input can exceed the JavaScript call stack; Rust enforces
      // the library's configured nesting limit on the repair path below.
    }

    if (valid) {
      if (returnObjects) {
        return JSON.parse(jsonString);
      }

      return indent === null
        ? jsonString
        : JSON.stringify(JSON.parse(jsonString), null, indent);
    }
  }

  // Call Rust repair function
  const repaired = repairJsonRust(jsonString, ensureAscii, indent || 0);

  if (returnObjects) {
    // Parse the repaired JSON string
    try {
      return JSON.parse(repaired);
    } catch (e) {
      // If still invalid after repair, return null
      return null;
    }
  }

  return repaired;
}

/**
 * Repair and parse invalid JSON string to JavaScript object.
 * 
 * This is a convenience wrapper around repairJSON with returnObjects=true.
 * 
 * @param {string} jsonString - The potentially invalid JSON string to repair and parse
 * @param {Object} options - Additional options passed to repairJSON
 * @returns {any} The parsed JavaScript object
 */
function parseJSON(jsonString, options = {}) {
  return repairJSON(jsonString, { ...options, returnObjects: true });
}

module.exports = { repairJSON, parseJSON };
