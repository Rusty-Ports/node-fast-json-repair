# fast-json-repair

[![CI](https://github.com/Rusty-Ports/node-fast-json-repair/actions/workflows/ci.yml/badge.svg)](https://github.com/Rusty-Ports/node-fast-json-repair/actions/workflows/ci.yml)
[![Node.js 22+](https://img.shields.io/badge/node-22%2B-brightgreen.svg)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A native JSON repair library for Node.js, powered by Rust. It repairs common malformed JSON produced by Large Language Models (LLMs), hand-edited configuration files, and incomplete API responses.

## 🙏 Attribution

This library is a **Rust port inspired by** the excellent [json_repair](https://github.com/mangiucugna/json_repair) library created by [Stefano Baccianella](https://github.com/mangiucugna). The original Python implementation established the repair approach used for malformed JSON from LLMs and other imperfect sources.

**All credit for the original concept and repair design goes to Stefano Baccianella.** This Node.js port exposes a small JavaScript API backed by a native Rust parser.

If you find this project useful, please also consider starring the [original json_repair repository](https://github.com/mangiucugna/json_repair).

## Features

- 🚀 **Native Rust core**: Repair and formatting logic runs in a compiled native module
- 🔧 **Automatic repair**: Fixes common quoting, delimiter, literal, and truncation errors
- 🟢 **Modern Node.js**: Supports Node.js 22 and later
- 📦 **Prebuilt releases**: Release automation builds native packages for macOS, Linux, and Windows
- 🌐 **Configurable Unicode**: Preserve Unicode or emit ASCII-only JSON
- 🧩 **Two return modes**: Return a repaired JSON string or a parsed JavaScript value

## Compatibility with jsonrepair

This project covers a focused subset of the [jsonrepair](https://github.com/josdejong/jsonrepair) API and behavior. It is **not a drop-in replacement** for that package.

**✅ Included:**

- `repairJSON()` for repairing malformed input into a JSON string
- `parseJSON()` for repairing and returning a JavaScript value
- Single-quoted strings and unquoted identifier keys
- Python literals: `True`, `False`, and `None`
- Missing, extra, and trailing commas
- Missing closing brackets and braces
- Common escape-sequence and Unicode formatting
- Optional indentation and ASCII-only output

**❌ Not included:**

- Streaming transforms
- Command-line interface
- Browser or edge-runtime builds
- ESM and UMD bundles
- Advanced repairs such as comments, JSONP, MongoDB data types, and fenced Markdown extraction

**Key differences:**

- The parser is delivered as a platform-specific N-API native module
- The public API uses `repairJSON()` and `parseJSON()`
- `ensureAscii` defaults to `true`
- Native-call overhead makes performance workload-dependent; see [Performance](#performance)

## Installation

### Quick Install

```bash
npm install fast-json-repair
```

The release workflow builds packages for:

- **macOS**: x64 and ARM64 (Apple Silicon)
- **Linux glibc**: x64 and ARM64
- **Linux musl**: x64 and ARM64
- **Windows**: x64

### Build from Source

<details>
<summary>Click to expand build instructions</summary>

#### Prerequisites

- Node.js 22 or later
- npm
- Rust toolchain (`curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`)

#### Quick Start

```bash
# Clone the repository
git clone https://github.com/Rusty-Ports/node-fast-json-repair.git
cd node-fast-json-repair

# Install dependencies, build the native module, and run the tests
./setup.sh
```

The setup script will:

- ✅ Verify Node.js 22+
- ✅ Install Rust when it is missing
- ✅ Install npm dependencies
- ✅ Build the native extension
- ✅ Run the test suite

#### Manual Build Steps

```bash
# Clone the repository
git clone https://github.com/Rusty-Ports/node-fast-json-repair.git
cd node-fast-json-repair

npm install
npm run build
npm test
```

</details>

## Usage

```javascript
const { repairJSON, parseJSON } = require('fast-json-repair');

// Fix broken JSON
const broken = "{'name': 'John', active: True}";
const fixed = repairJSON(broken);
console.log(fixed); // {"name":"John","active":true}

// Parse directly to a JavaScript value
const data = parseJSON("{'key': 'value'}");
console.log(data); // { key: 'value' }

// Preserve Unicode in the repaired string
const text = "{'message': '你好世界'}";
const unicode = repairJSON(text, { ensureAscii: false });
console.log(unicode); // {"message":"你好世界"}

// Format with indentation
const formatted = repairJSON("{'enabled': True}", { indent: 2 });
console.log(formatted);
```

## What It Repairs

The parser repairs these common malformed-JSON patterns:

| Issue | Repair |
|---|---|
| Single quotes | Converted to double quotes |
| Unquoted identifier keys | Wrapped in double quotes |
| Python literals (`True`/`False`/`None`) | Converted to `true`/`false`/`null` |
| Trailing commas | Removed |
| Missing commas | Added |
| Extra commas | Removed |
| Unclosed brackets or braces | Closed automatically |
| Common invalid escape sequences | Normalized |
| Unicode characters | Preserved or escaped, depending on `ensureAscii` |

## API Reference

### `repairJSON(jsonString, options)`

Repairs malformed JSON and returns a valid JSON string by default.

**Parameters:**

- `jsonString` (`string`): Input to repair
- `options` (`object`, optional):
  - `returnObjects` (`boolean`, default `false`): Return a parsed JavaScript value
  - `skipJsonLoads` (`boolean`, default `false`): Skip the initial `JSON.parse` fast-path attempt
  - `ensureAscii` (`boolean`, default `true`): Escape non-ASCII output
  - `indent` (`number | null`, default `null`): Spaces per indentation level, or compact output when `null`

**Returns:**

- `string` by default
- A JavaScript value when `returnObjects` is `true`

```javascript
repairJSON("{'key': 'value'}");
// '{"key":"value"}'

repairJSON("{'key': 'value'}", { returnObjects: true });
// { key: 'value' }

repairJSON("{'message': '你好'}", { ensureAscii: false });
// '{"message":"你好"}'

repairJSON("{'enabled': True}", { indent: 2 });
// {
//   "enabled": true
// }
```

### `parseJSON(jsonString, options)`

Repairs malformed JSON and returns the parsed JavaScript value. This is equivalent to calling `repairJSON()` with `returnObjects: true`.

**Parameters:**

- `jsonString` (`string`): Input to repair and parse
- `options` (`object`, optional): Additional `repairJSON()` options

**Returns:**

- The repaired JavaScript value, or `null` if the repaired output cannot be parsed

```javascript
const user = parseJSON("{'name': 'Alice', active: True}");
console.log(user);
// { name: 'Alice', active: true }
```

## Performance

The native implementation has a workload-dependent performance profile. It performs best on larger malformed inputs and long strings; small documents can be faster in pure JavaScript because a native call has fixed overhead.

### Fast Path Optimization

The wrapper chooses between two paths:

**JavaScript fast path:**

- Input is already valid JSON
- `skipJsonLoads` is `false`
- `ensureAscii` is `false`

**Rust repair path:**

- Input needs repair
- `skipJsonLoads` is `true`
- ASCII-only output is requested

When `returnObjects` is enabled on the Rust path, the repaired string is parsed once more in JavaScript before being returned.

### Benchmark Results

Version 0.1.0 was compared with `jsonrepair` 3.13.1 on Node.js 22.22.1 using an Apple M4 Max. The suite contains 18 deterministic workloads, with 10 timed runs and 3 warmups per case. Correctness validation occurs outside the timed region, and both libraries emit non-ASCII output for a closer comparison.

| Workload | fast-json-repair | jsonrepair | Relative speed |
|---|---:|---:|---:|
| Simple malformed object | 0.004 ms | 0.001 ms | 0.32x |
| Malformed array, 1000 numbers | 0.094 ms | 0.134 ms | 1.43x |
| Malformed object, 500 keys | 0.154 ms | 0.167 ms | 1.09x |
| Malformed array, 1000 objects | 1.358 ms | 1.633 ms | 1.20x |
| Malformed 10K string | 0.042 ms | 0.090 ms | 2.13x |
| Valid array, 1000 objects | 1.331 ms | 0.926 ms | 0.70x |
| Valid array, 5000 numbers | 0.357 ms | 0.472 ms | 1.32x |

### Performance Characteristics

- **Malformed geometric mean:** 0.76x (`jsonrepair` was 1.32x faster)
- **Valid geometric mean:** 0.69x (`jsonrepair` was 1.45x faster)
- **All cases:** 0.73x (`jsonrepair` was 1.37x faster)
- **Best measured workload:** 2.13x faster on a malformed 10K string
- **Large malformed structures:** 1.09-1.43x faster in the representative cases above
- **20K malformed objects:** 19.636 ms to a string and 22.405 ms to a JavaScript object
- **100K string payload:** 0.353 ms at depth 1 and 4.881 ms at depth 900

These results are a baseline, not a universal ranking. Native-call overhead, document shape, repair type, CPU, and Node.js version all affect the result.

Run the deterministic suite on your system:

```bash
npm run bench

# Customize the run count, warmups, or random seed
npm run bench -- --runs 20 --warmups 5 --seed 42
```

## Deployment

The root package loads the correct platform package at runtime. Release automation builds and verifies seven targets before publishing:

| Platform | Architectures |
|---|---|
| macOS | x64, ARM64 |
| Linux glibc | x64, ARM64 |
| Linux musl | x64, ARM64 |
| Windows | x64 |

For AWS workloads, the Linux x64 packages cover standard EC2 and Lambda environments, while Linux ARM64 packages cover Graviton. Choose the glibc or musl build that matches the base image.

## Development

### Quick Reference

| Task | Command |
|---|---|
| **Setup** | `./setup.sh` |
| **Build (debug)** | `npm run build:debug` |
| **Build (release)** | `npm run build` |
| **Run tests** | `npm test` |
| **Run benchmarks** | `npm run bench` |
| **Format check** | `cargo fmt -- --check` |
| **Lint Rust** | `cargo clippy --all-targets --all-features -- -D warnings` |
| **Verify release artifacts** | `npm run verify:artifacts` |
| **Inspect package contents** | `npm pack --dry-run --ignore-scripts` |

### Quick Setup

```bash
# Automated setup
./setup.sh

# Or manually
npm install
npm run build
npm test
```

### Common Commands

```bash
# Run one deterministic benchmark pass quickly
npm run bench -- --runs 3 --warmups 1 --skip-diagnostics

# Build a specific native target
npm run build -- --target aarch64-apple-darwin

# Run the Rust quality checks used by CI
cargo fmt -- --check
cargo clippy --all-targets --all-features -- -D warnings
```

### Project Structure

```text
node-fast-json-repair/
├── src/
│   └── lib.rs                  # Rust lexer, parser, and formatter
├── __test__/
│   └── test_all.test.mjs       # Vitest test suite
├── benchmarks/
│   └── benchmark.mjs           # Deterministic performance comparison
├── npm/                        # Platform-specific npm packages
├── scripts/
│   └── verify-artifacts.mjs    # Release artifact verification
├── wrapper.js                  # Public CommonJS API
├── index.js                    # Generated napi-rs platform loader
├── index.d.ts                  # Generated native declarations
├── package.json                # npm package configuration
└── Cargo.toml                  # Rust crate configuration
```

### Typical Workflow

1. **Make changes** — Edit Rust in `src/` or the JavaScript wrapper
2. **Rebuild** — Run `npm run build`
3. **Test** — Run `npm test`
4. **Benchmark** — Run `npm run bench`
5. **Verify** — Run Rust formatting, Clippy, and package checks
6. **Release** — Push a tag matching the version in `package.json`

## License

MIT License, matching the original `json_repair` project.

## Credits & Acknowledgments

### Original Author

- **[Stefano Baccianella](https://github.com/mangiucugna)** — Creator of the original [json_repair](https://github.com/mangiucugna/json_repair) library
  - Original concept and algorithm design
  - Python implementation
  - Comprehensive repair behavior and edge cases

### This Node.js Port

- Native repair implementation in Rust
- Node.js bindings built with [napi-rs](https://napi.rs/)
- Cross-platform native package automation
- JavaScript wrapper providing string and object return modes

### Special Thanks

A huge thank you to Stefano Baccianella for creating `json_repair` and making it open source. This project would not exist without the original implementation and the community around it.

If you appreciate this port, please also support the [original json_repair project](https://github.com/mangiucugna/json_repair).
