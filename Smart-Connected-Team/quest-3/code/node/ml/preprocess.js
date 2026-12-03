const fs = require('node:fs/promises');
const tf = require('@tensorflow/tfjs');
const { LABELS, LABEL_TO_INDEX, DATA_SCHEMA } = require('./config');

function parseCsvLine(line) {
  return line.split(',').map((part) => part.trim());
}

function assertHeaders(headers) {
  const expected = DATA_SCHEMA.headers;
  if (headers.length !== expected.length) {
    throw new Error(`Expected ${expected.length} columns but found ${headers.length}.`);
  }
  for (let i = 0; i < expected.length; i += 1) {
    if (headers[i] !== expected[i]) {
      throw new Error(
        `Invalid header at column ${i + 1}. Expected "${expected[i]}", got "${headers[i]}".`
      );
    }
  }
}

async function loadLabeledSamples(csvPath) {
  const text = await fs.readFile(csvPath, 'utf8');
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    throw new Error(`CSV ${csvPath} must include a header and at least one row.`);
  }

  const headers = parseCsvLine(lines[0]);
  assertHeaders(headers);

  const samples = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [xRaw, yRaw, zRaw, labelRaw] = parseCsvLine(lines[i]);
    const x = Number(xRaw);
    const y = Number(yRaw);
    const z = Number(zRaw);
    const label = String(labelRaw || '').toLowerCase();

    if (![x, y, z].every(Number.isFinite)) {
      throw new Error(`Invalid numeric value on CSV line ${i + 1}.`);
    }
    if (!(label in LABEL_TO_INDEX)) {
      throw new Error(`Unsupported label "${label}" on CSV line ${i + 1}.`);
    }

    samples.push({ x, y, z, label });
  }

  return samples;
}

function modeLabel(labels) {
  const counts = Object.fromEntries(LABELS.map((label) => [label, 0]));
  for (const label of labels) counts[label] += 1;
  return LABELS.reduce((best, label) => (counts[label] > counts[best] ? label : best), LABELS[0]);
}

function createWindows(samples, windowSize, stride) {
  if (samples.length < windowSize) {
    throw new Error(
      `Not enough samples (${samples.length}) for one window of size ${windowSize}.`
    );
  }
  const windows = [];
  for (let start = 0; start <= samples.length - windowSize; start += stride) {
    const slice = samples.slice(start, start + windowSize);
    windows.push({
      values: slice.map((sample) => [sample.x, sample.y, sample.z]),
      label: modeLabel(slice.map((sample) => sample.label))
    });
  }
  return windows;
}

function shuffleInPlace(values, random = Math.random) {
  for (let i = values.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
}

function stratifiedSplit(windows, testFraction, validationFraction) {
  const byLabel = new Map(LABELS.map((label) => [label, []]));
  for (const window of windows) byLabel.get(window.label).push(window);

  const train = [];
  const val = [];
  const test = [];

  for (const label of LABELS) {
    const group = byLabel.get(label);
    if (group.length < 3) {
      throw new Error(`Need at least 3 windows for label "${label}" for train/val/test split.`);
    }
    shuffleInPlace(group);
    const testCount = Math.max(1, Math.floor(group.length * testFraction));
    const valCount = Math.max(1, Math.floor(group.length * validationFraction));
    const trainCount = group.length - testCount - valCount;
    if (trainCount < 1) {
      throw new Error(`No training windows left for "${label}".`);
    }
    train.push(...group.slice(0, trainCount));
    val.push(...group.slice(trainCount, trainCount + valCount));
    test.push(...group.slice(trainCount + valCount));
  }

  shuffleInPlace(train);
  shuffleInPlace(val);
  shuffleInPlace(test);
  return { train, val, test };
}

function computeNormalizationStats(windows) {
  let count = 0;
  const sum = [0, 0, 0];
  for (const window of windows) {
    for (const row of window.values) {
      sum[0] += row[0];
      sum[1] += row[1];
      sum[2] += row[2];
      count += 1;
    }
  }
  const mean = sum.map((value) => value / count);
  const variance = [0, 0, 0];
  for (const window of windows) {
    for (const row of window.values) {
      for (let i = 0; i < 3; i += 1) {
        const delta = row[i] - mean[i];
        variance[i] += delta * delta;
      }
    }
  }
  const std = variance.map((value) => Math.sqrt(value / count) || 1);
  return { mean, std };
}

function normalizeWindow(windowValues, stats) {
  return windowValues.map((row) =>
    row.map((value, axis) => (value - stats.mean[axis]) / stats.std[axis])
  );
}

function flattenWindow(windowValues) {
  const flat = [];
  for (const row of windowValues) {
    flat.push(row[0], row[1], row[2]);
  }
  return flat;
}

function windowsToTensors(windows, stats) {
  const xs = [];
  const ys = [];
  for (const item of windows) {
    xs.push(flattenWindow(normalizeWindow(item.values, stats)));
    ys.push(LABEL_TO_INDEX[item.label]);
  }
  return {
    xs: tf.tensor2d(xs),
    ys: tf.tensor1d(ys, 'float32')
  };
}

function summarizeByLabel(windows) {
  const summary = Object.fromEntries(LABELS.map((label) => [label, 0]));
  for (const item of windows) summary[item.label] += 1;
  return summary;
}

module.exports = {
  loadLabeledSamples,
  createWindows,
  stratifiedSplit,
  computeNormalizationStats,
  normalizeWindow,
  flattenWindow,
  windowsToTensors,
  summarizeByLabel
};
