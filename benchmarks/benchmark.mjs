#!/usr/bin/env node
/**
 * Deterministic performance comparison with the reference jsonrepair package.
 */

import { cpus } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { repairJSON } from '../wrapper.js';
import { jsonrepair } from 'jsonrepair';

const FAST_OPTIONS = Object.freeze({ ensureAscii: false });

function parseArguments(argv) {
  const options = {
    runs: 10,
    warmups: 3,
    seed: 0,
    skipDiagnostics: false,
    requireAllFaster: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--skip-diagnostics') {
      options.skipDiagnostics = true;
      continue;
    }
    if (argument === '--require-all-faster') {
      options.requireAllFaster = true;
      continue;
    }

    const [name, inlineValue] = argument.split('=', 2);
    const value = inlineValue ?? argv[index + 1];
    if (inlineValue === undefined) {
      index += 1;
    }

    if (name === '--runs') {
      options.runs = Number.parseInt(value, 10);
    } else if (name === '--warmups') {
      options.warmups = Number.parseInt(value, 10);
    } else if (name === '--seed') {
      options.seed = Number.parseInt(value, 10);
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }

  for (const name of ['runs', 'warmups']) {
    if (!Number.isInteger(options[name]) || options[name] < 0) {
      throw new Error(`--${name} must be a non-negative integer`);
    }
  }
  if (options.runs === 0) {
    throw new Error('--runs must be greater than zero');
  }
  if (!Number.isInteger(options.seed)) {
    throw new Error('--seed must be an integer');
  }

  return options;
}

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function choose(random, values) {
  return values[Math.floor(random() * values.length)];
}

function randomLetters(random, length) {
  let result = '';
  for (let index = 0; index < length; index += 1) {
    result += String.fromCharCode(97 + Math.floor(random() * 26));
  }
  return result;
}

function generateSamples(seed = 0) {
  const random = createRandom(seed);
  const samples = [
    ['Simple quotes', "{'name':'John','age':30,'city':'New York'}"],
    [
      'Medium nested',
      `{
        'users': [
          {'id': 1, 'name': 'Alice', active: True, 'tags': ['admin', 'user']},
          {'id': 2, 'name': 'Bob', active: False, 'tags': ['user']},
          {'id': 3, 'name': 'Charlie', active: None, 'tags': ['moderator']}
        ],
        metadata: {'total': 3, last_updated: '2024-01-01'}
      }`,
    ],
    [
      'Malformed array (1000 numbers)',
      `[${Array.from({ length: 1000 }, (_, index) => index).join(',')},]`,
    ],
    [
      'Deep nesting (50)',
      `${Array.from({ length: 50 }, (_, index) => `{level_${index}:`).join('')}'deep'`,
    ],
  ];

  const largeObject = Array.from({ length: 500 }, (_, index) => {
    const value = choose(random, [
      `'value_${index}'`,
      String(index),
      'True',
      'False',
      'None',
    ]);
    return `key_${index}:${value}`;
  }).join(',');
  samples.push(['Malformed object (500 keys)', `{${largeObject},}`]);

  samples.push([
    'Complex mixed',
    `{
      users: [
        {id: 1, name: 'Alice', active: True, score: 95.5,},
        {id: 2, name: 'Bob', active: False, score: 87.3,},
        {id: 3, name: 'Charlie', active: True, score: 92.1,}
      ],
      settings: {
        theme: 'dark',
        notifications: {email: True, push: False, sms: None},
        preferences: ['option1', 'option2', 'option3',]
      }
    }`,
  ]);

  const objectArray = Array.from({ length: 1000 }, (_, index) => {
    const name = randomLetters(random, 10);
    const active = choose(random, ['True', 'False', 'None']);
    return `{id:${index},name:'${name}',value:${random()},active:${active}}`;
  });
  samples.push([
    'Malformed array (1000 objects)',
    `[${objectArray.join(',')},]`,
  ]);

  samples.push(
    [
      'Unicode and special characters',
      "{message:'你好世界',emoji:'😀🎉🚀',special:'line\\nbreak',numbers:[1,2,3,]}",
    ],
    [
      'Malformed 10K string',
      `{data:'${randomLetters(random, 10_000)}',count:10000,}`,
    ],
    [
      'Missing commas',
      '{"a":1 "b":2 "c":3 "nested":{"value":42 "ok":true} "items":[1 2 3]}',
    ],
  );

  const validValues = [
    ['VALID: Small ASCII', { name: 'John', age: 30, active: true }],
    [
      'VALID: Unicode',
      { name: '张三', message: '你好世界', emoji: '😀🎉', japanese: 'こんにちは' },
    ],
    [
      'VALID: Nested',
      {
        users: [
          { id: 1, name: 'Alice', active: true },
          { id: 2, name: 'Bob', active: false },
        ],
        metadata: { total: 2, page: 1 },
      },
    ],
    [
      'VALID: Large array (1000 objects)',
      Array.from({ length: 1000 }, (_, index) => ({
        id: index,
        value: `item_${index}`,
        active: index % 2 === 0,
      })),
    ],
    [
      'VALID: Large object (500 keys)',
      Object.fromEntries(
        Array.from({ length: 500 }, (_, index) => [
          `key_${index}`,
          {
            value: `value_${index}`,
            index,
            active: index % 2 === 0,
          },
        ]),
      ),
    ],
    [
      'VALID: Very large array (5000 numbers)',
      Array.from({ length: 5000 }, (_, index) => index),
    ],
    [
      'VALID: Long string (10K)',
      { description: 'x'.repeat(10_000), metadata: { length: 10_000 } },
    ],
    [
      'VALID: Mixed types',
      {
        string: 'test',
        number: 42.5,
        boolean: true,
        null: null,
        array: [1, 2, 3],
        object: { nested: true },
      },
    ],
  ];
  samples.push(
    ...validValues.map(([name, value]) => [name, JSON.stringify(value)]),
  );

  return samples;
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const midpoint = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[midpoint - 1] + sorted[midpoint]) / 2
    : sorted[midpoint];
}

function geometricMean(values) {
  return Math.exp(
    values.reduce((total, value) => total + Math.log(value), 0) / values.length,
  );
}

function findFirstDifference(left, right, path = '$') {
  if (Object.is(left, right)) {
    return null;
  }
  if (
    left === null || right === null ||
    typeof left !== 'object' || typeof right !== 'object'
  ) {
    return `${path}: ${JSON.stringify(left)} !== ${JSON.stringify(right)}`;
  }

  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (!isDeepStrictEqual(leftKeys, rightKeys)) {
    return `${path}: keys ${JSON.stringify(leftKeys)} !== ${JSON.stringify(rightKeys)}`;
  }
  for (const key of leftKeys) {
    const difference = findFirstDifference(left[key], right[key], `${path}.${key}`);
    if (difference !== null) {
      return difference;
    }
  }
  return null;
}

function callsPerRun(sampleLength) {
  if (sampleLength < 1_000) {
    return 1_000;
  }
  if (sampleLength < 20_000) {
    return 100;
  }
  if (sampleLength < 100_000) {
    return 20;
  }
  return 10;
}

function validateRepair(repairFunction, sample) {
  JSON.parse(repairFunction(sample));
}

function medianRuntimeMs(
  repairFunction,
  sample,
  { runs, warmups, batchSize = callsPerRun(sample.length) },
) {
  validateRepair(repairFunction, sample);
  for (let index = 0; index < warmups; index += 1) {
    repairFunction(sample);
  }

  const timings = [];
  for (let run = 0; run < runs; run += 1) {
    const started = process.hrtime.bigint();
    for (let call = 0; call < batchSize; call += 1) {
      repairFunction(sample);
    }
    const elapsed = process.hrtime.bigint() - started;
    timings.push(Number(elapsed) / 1_000_000 / batchSize);
  }
  return median(timings);
}

function runComparison(samples, options) {
  const fastRepair = (sample) => repairJSON(sample, FAST_OPTIONS);
  const results = [];

  for (const [name, sample] of samples) {
    const fastValue = JSON.parse(fastRepair(sample));
    const referenceValue = JSON.parse(jsonrepair(sample));
    if (!isDeepStrictEqual(fastValue, referenceValue)) {
      throw new Error(
        `Semantic mismatch in benchmark case ${name}: ` +
          findFirstDifference(fastValue, referenceValue),
      );
    }

    const fastMs = medianRuntimeMs(fastRepair, sample, options);
    const referenceMs = medianRuntimeMs(jsonrepair, sample, options);
    results.push({
      name,
      bytes: Buffer.byteLength(sample),
      fastMs,
      referenceMs,
      speedup: referenceMs / fastMs,
    });
  }

  return results;
}

function printResults(results) {
  console.log(
    `${'Test case'.padEnd(39)} ${'bytes'.padStart(9)} ${'fast (ms)'.padStart(11)} ` +
      `${'reference (ms)'.padStart(15)} ${'speedup'.padStart(10)}`,
  );
  console.log('-'.repeat(90));

  const malformedSpeedups = [];
  const validSpeedups = [];
  for (const result of results) {
    const displayName = result.name.replace('VALID: ', '');
    console.log(
      `${displayName.padEnd(39)} ${String(result.bytes).padStart(9)} ` +
        `${result.fastMs.toFixed(3).padStart(11)} ` +
        `${result.referenceMs.toFixed(3).padStart(15)} ` +
        `${`${result.speedup.toFixed(2)}x`.padStart(10)}`,
    );

    const target = result.name.startsWith('VALID:')
      ? validSpeedups
      : malformedSpeedups;
    target.push(result.speedup);
  }

  const allSpeedups = [...malformedSpeedups, ...validSpeedups];
  console.log('-'.repeat(90));
  console.log(
    'Geometric-mean speedup: ' +
      `malformed=${geometricMean(malformedSpeedups).toFixed(2)}x, ` +
      `valid=${geometricMean(validSpeedups).toFixed(2)}x, ` +
      `all=${geometricMean(allSpeedups).toFixed(2)}x`,
  );
}

function medianCall(call, options) {
  for (let index = 0; index < options.warmups; index += 1) {
    call();
  }

  const timings = [];
  for (let run = 0; run < options.runs; run += 1) {
    const started = process.hrtime.bigint();
    call();
    timings.push(Number(process.hrtime.bigint() - started) / 1_000_000);
  }
  return median(timings);
}

function printHotPathDiagnostics(options) {
  const itemCount = 20_000;
  const malformed = `{items:[${Array.from(
    { length: itemCount },
    (_, index) => `{id:${index},name:'item_${index}',active:True}`,
  ).join(',')}]}`;
  const stringMs = medianCall(
    () => repairJSON(malformed, FAST_OPTIONS),
    options,
  );
  const objectMs = medianCall(
    () => repairJSON(malformed, {
      ...FAST_OPTIONS,
      returnObjects: true,
    }),
    options,
  );

  const payload = 'x'.repeat(100_000);
  const shallow = `['${payload}']`;
  const deep = `${'['.repeat(900)}'${payload}'${']'.repeat(900)}`;
  const shallowMs = medianCall(
    () => repairJSON(shallow, { ...FAST_OPTIONS, skipJsonLoads: true }),
    options,
  );
  const deepMs = medianCall(
    () => repairJSON(deep, { ...FAST_OPTIONS, skipJsonLoads: true }),
    options,
  );

  console.log('\nHot-path diagnostics');
  console.log('-'.repeat(90));
  console.log(`Invalid 20K objects -> string: ${stringMs.toFixed(3)} ms`);
  console.log(`Invalid 20K objects -> object: ${objectMs.toFixed(3)} ms`);
  console.log(`100K payload at depth 1:        ${shallowMs.toFixed(3)} ms`);
  console.log(`100K payload at depth 900:      ${deepMs.toFixed(3)} ms`);
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const samples = generateSamples(options.seed);
  const cpu = cpus()[0]?.model ?? 'unknown CPU';

  console.log(
    `Benchmarking ${samples.length} deterministic samples with ` +
      `${options.runs} timed runs and ${options.warmups} warmups each.`,
  );
  console.log(`Runtime: Node ${process.version} on ${process.platform}/${process.arch}`);
  console.log(`CPU: ${cpu}`);
  console.log('Comparison mode: ensureAscii=false (matching jsonrepair output)\n');

  const results = runComparison(samples, options);
  printResults(results);
  if (!options.skipDiagnostics) {
    printHotPathDiagnostics(options);
  }

  if (options.requireAllFaster) {
    const regressions = results.filter(({ speedup }) => speedup < 1);
    if (regressions.length > 0) {
      const details = regressions
        .map(({ name, speedup }) => `${name}=${speedup.toFixed(2)}x`)
        .join(', ');
      throw new Error(`Performance gate failed: ${details}`);
    }
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
