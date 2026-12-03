const fs = require('node:fs/promises');
const path = require('node:path');
const tf = require('@tensorflow/tfjs');
const { LABELS, DEFAULTS } = require('./config');
const {
  loadLabeledSamples,
  createWindows,
  stratifiedSplit,
  computeNormalizationStats,
  windowsToTensors,
  summarizeByLabel
} = require('./preprocess');
const { saveModelArtifacts } = require('./model-io');

function parseArgs(argv) {
  const options = {
    dataPath: null,
    outputDir: path.resolve(process.cwd(), 'ml', 'artifacts'),
    windowSize: DEFAULTS.windowSize,
    stride: DEFAULTS.stride,
    epochs: DEFAULTS.epochs,
    batchSize: DEFAULTS.batchSize
  };

  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--data') options.dataPath = argv[++i];
    else if (token === '--out') options.outputDir = path.resolve(argv[++i]);
    else if (token === '--window') options.windowSize = Number(argv[++i]);
    else if (token === '--stride') options.stride = Number(argv[++i]);
    else if (token === '--epochs') options.epochs = Number(argv[++i]);
    else if (token === '--batch') options.batchSize = Number(argv[++i]);
    else throw new Error(`Unknown arg: ${token}`);
  }

  if (!options.dataPath) {
    throw new Error('Missing required --data path/to/dataset.csv');
  }
  options.dataPath = path.resolve(options.dataPath);
  return options;
}

function buildModel(inputShape, classCount, learningRate) {
  const model = tf.sequential();
  model.add(tf.layers.dense({ units: 64, activation: 'relu', inputShape: [inputShape] }));
  model.add(tf.layers.dropout({ rate: 0.2 }));
  model.add(tf.layers.dense({ units: 32, activation: 'relu' }));
  model.add(tf.layers.dense({ units: classCount, activation: 'softmax' }));
  model.compile({
    optimizer: tf.train.adam(learningRate),
    loss: 'sparseCategoricalCrossentropy',
    metrics: ['accuracy']
  });
  return model;
}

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

function confusionMatrix(actualLabels, predictedLabels, classCount) {
  const matrix = Array.from({ length: classCount }, () =>
    Array.from({ length: classCount }, () => 0)
  );
  for (let i = 0; i < actualLabels.length; i += 1) {
    matrix[actualLabels[i]][predictedLabels[i]] += 1;
  }
  return matrix;
}

function computeClassMetrics(matrix) {
  const metrics = {};
  for (let i = 0; i < LABELS.length; i += 1) {
    const tp = matrix[i][i];
    const fn = matrix[i].reduce((a, b) => a + b, 0) - tp;
    const fp = matrix.reduce((sum, row) => sum + row[i], 0) - tp;
    const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
    const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    metrics[LABELS[i]] = { precision, recall, f1, support: tp + fn };
  }
  return metrics;
}

async function main() {
  const options = parseArgs(process.argv);
  await tf.setBackend('cpu');
  await tf.ready();

  const samples = await loadLabeledSamples(options.dataPath);
  const windows = createWindows(samples, options.windowSize, options.stride);
  const split = stratifiedSplit(
    windows,
    DEFAULTS.testFraction,
    DEFAULTS.validationFraction
  );
  const stats = computeNormalizationStats(split.train);
  const train = windowsToTensors(split.train, stats);
  const val = windowsToTensors(split.val, stats);
  const test = windowsToTensors(split.test, stats);

  const model = buildModel(train.xs.shape[1], LABELS.length, DEFAULTS.learningRate);

  console.log('Training windows by class:', summarizeByLabel(split.train));
  console.log('Validation windows by class:', summarizeByLabel(split.val));
  console.log('Test windows by class:', summarizeByLabel(split.test));

  const history = await model.fit(train.xs, train.ys, {
    epochs: options.epochs,
    batchSize: options.batchSize,
    validationData: [val.xs, val.ys],
    callbacks: {
      onEpochEnd: async (epoch, logs) => {
        const trainAcc = logs.acc ?? logs.accuracy ?? 0;
        const valAcc = logs.val_acc ?? logs.val_accuracy ?? 0;
        console.log(
          `Epoch ${epoch + 1}/${options.epochs} - loss=${logs.loss.toFixed(4)} acc=${trainAcc.toFixed(
            4
          )} val_loss=${logs.val_loss.toFixed(4)} val_acc=${valAcc.toFixed(4)}`
        );
      }
    }
  });

  const evalResult = model.evaluate(test.xs, test.ys, { verbose: 0 });
  const testLoss = (await evalResult[0].data())[0];
  const testAccuracy = (await evalResult[1].data())[0];

  const probs = model.predict(test.xs);
  const probsArray = await probs.array();
  const actual = (await test.ys.array()).map((value) => Math.round(value));
  const predicted = probsArray.map((row) => argmax(row));
  const matrix = confusionMatrix(actual, predicted, LABELS.length);
  const classMetrics = computeClassMetrics(matrix);

  await fs.mkdir(options.outputDir, { recursive: true });
  const modelPath = await saveModelArtifacts(model, options.outputDir);
  const metadataPath = path.join(options.outputDir, 'metadata.json');
  const metricsPath = path.join(options.outputDir, 'metrics.json');

  const metadata = {
    labels: LABELS,
    normalization: stats,
    feature: {
      channels: ['X', 'Y', 'Z'],
      windowSize: options.windowSize,
      stride: options.stride,
      flattenedLength: train.xs.shape[1]
    }
  };
  await fs.writeFile(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');

  const metrics = {
    inputData: options.dataPath,
    splitCounts: {
      train: split.train.length,
      validation: split.val.length,
      test: split.test.length
    },
    testLoss,
    testAccuracy,
    confusionMatrix: matrix,
    perClass: classMetrics,
    history: history.history
  };
  await fs.writeFile(metricsPath, `${JSON.stringify(metrics, null, 2)}\n`, 'utf8');

  console.log('Model artifacts:', modelPath);
  console.log('Metadata:', metadataPath);
  console.log('Metrics:', metricsPath);
  console.log('Test accuracy:', testAccuracy.toFixed(4));
  console.log('Confusion matrix:', JSON.stringify(matrix));

  tf.dispose([
    train.xs,
    train.ys,
    val.xs,
    val.ys,
    test.xs,
    test.ys,
    probs,
    ...evalResult
  ]);
}

main().catch((error) => {
  console.error('Training failed:', error.message);
  process.exit(1);
});
