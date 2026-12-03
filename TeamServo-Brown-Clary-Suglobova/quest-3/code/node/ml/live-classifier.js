const fs = require('node:fs/promises');
const path = require('node:path');
const tf = require('@tensorflow/tfjs');
const { DEFAULTS } = require('./config');
const { normalizeWindow, flattenWindow } = require('./preprocess');
const { loadModelArtifacts } = require('./model-io');

function argmax(values) {
  let bestIndex = 0;
  let bestValue = values[0];
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] > bestValue) {
      bestValue = values[i];
      bestIndex = i;
    }
  }
  return bestIndex;
}

class LiveClassifier {
  constructor(options = {}) {
    this.modelDir = options.modelDir || path.join(process.cwd(), 'ml', 'artifacts');
    this.smoothingWindows = options.smoothingWindows || DEFAULTS.smoothingWindows;
    this.model = null;
    this.metadata = null;
    this.ringBuffer = [];
    this.recentProbabilities = [];
    this.sinceLastPrediction = 0;
  }

  async init() {
    await tf.setBackend('cpu');
    await tf.ready();

    const metadataPath = path.join(this.modelDir, 'metadata.json');
    const modelPath = path.join(this.modelDir, 'model-artifacts.json');
    const metadataRaw = await fs.readFile(metadataPath, 'utf8');
    this.metadata = JSON.parse(metadataRaw);
    this.model = await loadModelArtifacts(modelPath);
  }

  averageProbabilities() {
    const length = this.recentProbabilities[0].length;
    const accum = Array.from({ length }, () => 0);
    for (const probs of this.recentProbabilities) {
      for (let i = 0; i < length; i += 1) accum[i] += probs[i];
    }
    return accum.map((value) => value / this.recentProbabilities.length);
  }

  async pushSample(sample) {
    if (!this.model || !this.metadata) return null;
    const { windowSize, stride } = this.metadata.feature;

    this.ringBuffer.push(sample);
    if (this.ringBuffer.length > windowSize) this.ringBuffer.shift();
    this.sinceLastPrediction += 1;

    if (this.ringBuffer.length < windowSize || this.sinceLastPrediction < stride) {
      return null;
    }
    this.sinceLastPrediction = 0;

    const normalized = normalizeWindow(this.ringBuffer, this.metadata.normalization);
    const flattened = flattenWindow(normalized);
    const input = tf.tensor2d([flattened], [1, flattened.length]);
    const output = this.model.predict(input);
    const probabilities = Array.from(await output.data());
    tf.dispose([input, output]);

    this.recentProbabilities.push(probabilities);
    if (this.recentProbabilities.length > this.smoothingWindows) {
      this.recentProbabilities.shift();
    }

    const smoothed = this.averageProbabilities();
    const bestIndex = argmax(smoothed);
    const labels = this.metadata.labels;
    return {
      label: labels[bestIndex],
      confidence: smoothed[bestIndex],
      probabilities: Object.fromEntries(labels.map((label, i) => [label, smoothed[i]])),
      ts: new Date().toISOString()
    };
  }
}

module.exports = {
  LiveClassifier
};
