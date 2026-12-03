const LABELS = ['stationary', 'walking', 'running'];

const LABEL_TO_INDEX = Object.freeze(
  LABELS.reduce((acc, label, index) => {
    acc[label] = index;
    return acc;
  }, {})
);

const DATA_SCHEMA = Object.freeze({
  headers: ['X', 'Y', 'Z', 'Activity'],
  hasTimestamp: false
});

const DEFAULTS = Object.freeze({
  windowSize: 20,
  stride: 10,
  batchSize: 32,
  epochs: 50,
  learningRate: 0.001,
  testFraction: 0.15,
  validationFraction: 0.15,
  smoothingWindows: 5
});

module.exports = {
  LABELS,
  LABEL_TO_INDEX,
  DATA_SCHEMA,
  DEFAULTS
};
