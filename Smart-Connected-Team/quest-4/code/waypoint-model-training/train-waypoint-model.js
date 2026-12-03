/*
 * Driving-policy trainer.
 *
 * Inputs  (per row): current pose (x, y, yaw) plus the next NUM_WAYPOINTS
 *                    upcoming waypoints expressed in the car's BODY frame
 *                    (dx, dy relative to the current pose/heading).
 * Targets (per row): the expert's commanded (linear_vel, angular_vel).
 *
 * The trained network is therefore a goal-conditioned policy: given where the
 * car is and where the next few waypoints sit relative to it, it directly
 * predicts the velocity command that takes the car toward them. No PID stage
 * is required at inference time — just clamp the outputs to the robot's
 * velocity limits and send them.
 */

const fs = require('fs');
const path = require('path');
const tf = require('@tensorflow/tfjs');

const DEFAULT_DATA_DIR = path.resolve(__dirname, '..');
const DEFAULT_CSV_GLOB = /^limo_data.*\.csv$/;
const OUTPUT_MODEL_DIR = path.resolve(__dirname, 'artifacts', 'waypoint-model');
const NUM_WAYPOINTS = 3;
const TRAIN_RATIO = 0.8;
const EPOCHS = 120;
const BATCH_SIZE = 32;

const POSE_KEYS = ['x', 'y', 'yaw'];
const TARGET_KEYS = ['linear_vel', 'angular_vel'];

function buildFeatureKeys() {
  const keys = [...POSE_KEYS];
  for (let i = 1; i <= NUM_WAYPOINTS; i += 1) {
    keys.push(`wp${i}_dx_body`, `wp${i}_dy_body`);
  }
  return keys;
}
const FEATURE_KEYS = buildFeatureKeys();

/**
 * Centered moving-average smoothing.
 * Window size is the total number of rows averaged (1 = no-op). The window
 * is clipped at the start/end of the sequence so edge rows still get an
 * average over whatever data is available.
 */
function smoothSeries(values, window) {
  if (window <= 1) return values.slice();
  const half = Math.floor(window / 2);
  const out = new Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    const lo = Math.max(0, i - half);
    const hi = Math.min(values.length - 1, i + half);
    let sum = 0;
    for (let j = lo; j <= hi; j += 1) sum += values[j];
    out[i] = sum / (hi - lo + 1);
  }
  return out;
}

function parseCsvFile(filePath, smoothingWindow) {
  const csvText = fs.readFileSync(filePath, 'utf8').trim();
  const lines = csvText.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) {
    throw new Error(`CSV at ${filePath} has no data rows`);
  }

  const headers = lines[0].split(',');
  const headerToIndex = new Map(headers.map((name, idx) => [name, idx]));
  const neededHeaders = [
    ...POSE_KEYS,
    ...TARGET_KEYS,
    ...Array.from({ length: NUM_WAYPOINTS }, (_, i) => `wp${i + 1}_x`),
    ...Array.from({ length: NUM_WAYPOINTS }, (_, i) => `wp${i + 1}_y`)
  ];

  const missingHeaders = neededHeaders.filter((h) => !headerToIndex.has(h));
  if (missingHeaders.length > 0) {
    throw new Error(`CSV ${filePath} is missing headers: ${missingHeaders.join(', ')}`);
  }

  // Pass 1: collect every valid row (correct column count, finite numerics,
  // full waypoint set). Smoothing must happen on the in-order valid sequence
  // BEFORE the body-frame transform, and crucially must NOT cross CSV
  // boundaries (which is why this happens per file rather than after concat).
  const valid = [];
  let droppedNonFinite = 0;
  let droppedMissingWaypoints = 0;

  for (let lineIdx = 1; lineIdx < lines.length; lineIdx += 1) {
    const cols = lines[lineIdx].split(',');
    if (cols.length < headers.length) {
      droppedNonFinite += 1;
      continue;
    }

    const row = {};
    for (let i = 0; i < headers.length; i += 1) {
      row[headers[i]] = cols[i];
    }

    const x = Number(row.x);
    const y = Number(row.y);
    const yaw = Number(row.yaw);
    const linVel = Number(row.linear_vel);
    const angVel = Number(row.angular_vel);

    if (![x, y, yaw, linVel, angVel].every(Number.isFinite)) {
      droppedNonFinite += 1;
      continue;
    }

    const waypointsWorld = [];
    let validWaypoints = true;
    for (let i = 1; i <= NUM_WAYPOINTS; i += 1) {
      const wpX = Number(row[`wp${i}_x`]);
      const wpY = Number(row[`wp${i}_y`]);
      if (!Number.isFinite(wpX) || !Number.isFinite(wpY)) {
        validWaypoints = false;
        break;
      }
      waypointsWorld.push(wpX, wpY);
    }
    if (!validWaypoints) {
      droppedMissingWaypoints += 1;
      continue;
    }

    valid.push({ x, y, yaw, linVel, angVel, waypointsWorld });
  }

  // Pass 2: smooth the command sequences across this CSV's valid rows only.
  const linSmoothed = smoothSeries(valid.map((r) => r.linVel), smoothingWindow);
  const angSmoothed = smoothSeries(valid.map((r) => r.angVel), smoothingWindow);

  // Pass 3: emit features (with body-frame waypoint deltas) and smoothed
  // targets in row order.
  const featureRows = [];
  const targetRows = [];
  for (let i = 0; i < valid.length; i += 1) {
    const { x, y, yaw, waypointsWorld } = valid[i];
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    const waypointDeltas = [];
    for (let k = 0; k < waypointsWorld.length; k += 2) {
      const dxWorld = waypointsWorld[k] - x;
      const dyWorld = waypointsWorld[k + 1] - y;
      waypointDeltas.push(
        cosYaw * dxWorld + sinYaw * dyWorld,
        -sinYaw * dxWorld + cosYaw * dyWorld
      );
    }
    featureRows.push([x, y, yaw, ...waypointDeltas]);
    targetRows.push([linSmoothed[i], angSmoothed[i]]);
  }

  return { featureRows, targetRows, droppedNonFinite, droppedMissingWaypoints };
}

function parseCsvFiles(filePaths, smoothingWindow) {
  const allFeatures = [];
  const allTargets = [];
  const perFile = [];

  for (const filePath of filePaths) {
    const { featureRows, targetRows, droppedNonFinite, droppedMissingWaypoints } =
      parseCsvFile(filePath, smoothingWindow);
    perFile.push({
      filePath,
      kept: featureRows.length,
      droppedNonFinite,
      droppedMissingWaypoints
    });
    allFeatures.push(...featureRows);
    allTargets.push(...targetRows);
  }

  if (allFeatures.length < 16) {
    throw new Error(
      `Not enough valid rows across all CSVs (${allFeatures.length}). ` +
      `Record more driving data with complete waypoint labels.`
    );
  }

  return { featureRows: allFeatures, targetRows: allTargets, perFile };
}

const DEFAULT_SMOOTHING_WINDOW = 7;

function parseCliArgs(argv) {
  const rest = argv.slice(2);
  const result = {
    csvArgs: [],
    mirrorAugmentation: true,
    smoothingWindow: DEFAULT_SMOOTHING_WINDOW
  };

  for (const arg of rest) {
    if (arg === '--no-mirror') {
      result.mirrorAugmentation = false;
    } else if (arg === '--no-smoothing') {
      result.smoothingWindow = 1;
    } else if (arg.startsWith('--smoothing-window=')) {
      const raw = arg.slice('--smoothing-window='.length);
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isFinite(parsed) || parsed < 1) {
        throw new Error(`--smoothing-window expects a positive integer, got: ${raw}`);
      }
      result.smoothingWindow = parsed;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else {
      result.csvArgs.push(arg);
    }
  }

  return result;
}

function resolveCsvPaths(csvArgs) {
  if (csvArgs.length > 0) {
    return csvArgs.map((p) => path.resolve(p));
  }
  const single = path.join(DEFAULT_DATA_DIR, 'limo_data.csv');
  if (fs.existsSync(single)) {
    return [single];
  }
  const matches = fs
    .readdirSync(DEFAULT_DATA_DIR)
    .filter((f) => DEFAULT_CSV_GLOB.test(f))
    .map((f) => path.join(DEFAULT_DATA_DIR, f))
    .sort();
  if (matches.length === 0) {
    throw new Error(
      `No CSV path provided and no limo_data*.csv found in ${DEFAULT_DATA_DIR}. ` +
      `Pass one or more CSV paths as arguments.`
    );
  }
  return matches;
}

/**
 * Reflect a (features, targets) sample across the world y=0 axis.
 *
 * Mathematically the mirror takes:
 *   world (x, y)            -> (x, -y)
 *   yaw                     -> -yaw
 *   body-frame (dx, dy)     -> (dx, -dy)         (left/right flip)
 *   (linear_vel, angular_vel) -> (linear_vel, -angular_vel)
 *
 * Forward speed is unchanged; the yaw-rate flips sign because what was a
 * right turn in the original world is a left turn in its mirror image.
 * Applied only to the training set so validation metrics remain on real data.
 */
function mirrorRow(featureRow, targetRow) {
  const [x, y, yaw, ...waypointPairs] = featureRow;
  const mirroredPose = [x, -y, -yaw];
  const mirroredWaypoints = [];
  for (let i = 0; i < waypointPairs.length; i += 2) {
    mirroredWaypoints.push(waypointPairs[i], -waypointPairs[i + 1]);
  }
  const [linVel, angVel] = targetRow;
  return {
    features: [...mirroredPose, ...mirroredWaypoints],
    targets: [linVel, -angVel]
  };
}

function applyMirrorAugmentation(featureRows, targetRows) {
  const augmentedFeatures = featureRows.slice();
  const augmentedTargets = targetRows.slice();
  for (let i = 0; i < featureRows.length; i += 1) {
    const mirrored = mirrorRow(featureRows[i], targetRows[i]);
    augmentedFeatures.push(mirrored.features);
    augmentedTargets.push(mirrored.targets);
  }
  return { featureRows: augmentedFeatures, targetRows: augmentedTargets };
}

function shuffledIndices(size) {
  const indices = Array.from({ length: size }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices;
}

function splitByIndices(rows, indices) {
  return indices.map((idx) => rows[idx]);
}

function computeStats(rows) {
  const dims = rows[0].length;
  const mean = new Array(dims).fill(0);
  const std = new Array(dims).fill(0);

  for (const row of rows) {
    for (let i = 0; i < dims; i += 1) {
      mean[i] += row[i];
    }
  }
  for (let i = 0; i < dims; i += 1) {
    mean[i] /= rows.length;
  }

  for (const row of rows) {
    for (let i = 0; i < dims; i += 1) {
      const delta = row[i] - mean[i];
      std[i] += delta * delta;
    }
  }
  for (let i = 0; i < dims; i += 1) {
    std[i] = Math.sqrt(std[i] / rows.length) || 1.0;
  }

  return { mean, std };
}

function normalizeRows(rows, stats) {
  return rows.map((row) => row.map((value, i) => (value - stats.mean[i]) / stats.std[i]));
}

function denormalizeRow(row, stats) {
  return row.map((value, i) => value * stats.std[i] + stats.mean[i]);
}

async function saveModelArtifacts(model, outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });

  await model.save(
    tf.io.withSaveHandler(async (artifacts) => {
      if (!artifacts.weightData) {
        throw new Error('Model artifacts did not include weight binary data');
      }

      const modelJsonPath = path.join(outputDir, 'model.json');
      const weightsPath = path.join(outputDir, 'weights.bin');
      const modelJson = {
        format: artifacts.format || 'layers-model',
        generatedBy: artifacts.generatedBy || 'TensorFlow.js',
        convertedBy: artifacts.convertedBy || null,
        modelTopology: artifacts.modelTopology,
        weightsManifest: [
          {
            paths: ['weights.bin'],
            weights: artifacts.weightSpecs
          }
        ]
      };

      fs.writeFileSync(modelJsonPath, JSON.stringify(modelJson, null, 2));
      fs.writeFileSync(weightsPath, Buffer.from(artifacts.weightData));

      return {
        modelArtifactsInfo: {
          dateSaved: new Date(),
          modelTopologyType: 'JSON',
          modelTopologyBytes: Buffer.byteLength(JSON.stringify(artifacts.modelTopology), 'utf8'),
          weightSpecsBytes: Buffer.byteLength(JSON.stringify(artifacts.weightSpecs), 'utf8'),
          weightDataBytes: artifacts.weightData.byteLength
        }
      };
    })
  );
}

function formatPercent(value, digits = 1) {
  if (!Number.isFinite(value)) return 'n/a';
  return `${(value * 100).toFixed(digits)}%`;
}

function formatNumber(value, digits = 4) {
  if (!Number.isFinite(value)) return 'n/a';
  return value.toFixed(digits);
}

/**
 * Compute denormalized validation metrics:
 *   - per-channel MSE / RMSE / R² vs a "predict the train mean" baseline
 *   - confusion-style breakdown of how the model handles turns vs straights
 *     (because angular_vel is the hard channel to learn).
 */
async function computeValidationDiagnostics({
  model,
  valFeaturesNormalized,
  valTargetsRaw,
  trainTargetsRaw,
  targetStats,
  turnThreshold = 0.25,
  straightThreshold = 0.05
}) {
  const xVal = tf.tensor2d(valFeaturesNormalized);
  const predTensor = model.predict(xVal);
  const flatPred = await predTensor.data();
  tf.dispose([xVal, predTensor]);

  const numTargets = TARGET_KEYS.length;
  const predictionsRaw = [];
  for (let i = 0; i < flatPred.length; i += numTargets) {
    const slice = Array.from(flatPred.slice(i, i + numTargets));
    predictionsRaw.push(denormalizeRow(slice, targetStats));
  }

  const channelMetrics = TARGET_KEYS.map((key, j) => {
    const expert = valTargetsRaw.map((row) => row[j]);
    const predicted = predictionsRaw.map((row) => row[j]);
    const trainMean =
      trainTargetsRaw.reduce((acc, row) => acc + row[j], 0) / trainTargetsRaw.length;

    let modelSse = 0;
    let baselineSse = 0;
    for (let i = 0; i < expert.length; i += 1) {
      const modelDelta = expert[i] - predicted[i];
      const baselineDelta = expert[i] - trainMean;
      modelSse += modelDelta * modelDelta;
      baselineSse += baselineDelta * baselineDelta;
    }
    const modelMse = modelSse / expert.length;
    const baselineMse = baselineSse / expert.length;

    return {
      key,
      mse: modelMse,
      rmse: Math.sqrt(modelMse),
      baselineRmse: Math.sqrt(baselineMse),
      r2: baselineMse > 0 ? 1 - modelMse / baselineMse : 0
    };
  });

  const angIdx = TARGET_KEYS.indexOf('angular_vel');
  const turnSummary = {
    threshold: turnThreshold,
    straightThreshold,
    expertLeft: 0,
    expertRight: 0,
    expertStraight: 0,
    leftCommittedSameSign: 0,
    rightCommittedSameSign: 0,
    leftPredictedNearZero: 0,
    rightPredictedNearZero: 0,
    leftPredictedWrongSign: 0,
    rightPredictedWrongSign: 0,
    straightPredictedAsStraight: 0,
    straightPredictedAsTurn: 0
  };

  for (let i = 0; i < valTargetsRaw.length; i += 1) {
    const expertAng = valTargetsRaw[i][angIdx];
    const predAng = predictionsRaw[i][angIdx];

    if (expertAng > turnThreshold) {
      turnSummary.expertLeft += 1;
      if (predAng > turnThreshold) turnSummary.leftCommittedSameSign += 1;
      else if (predAng < -turnThreshold) turnSummary.leftPredictedWrongSign += 1;
      else turnSummary.leftPredictedNearZero += 1;
    } else if (expertAng < -turnThreshold) {
      turnSummary.expertRight += 1;
      if (predAng < -turnThreshold) turnSummary.rightCommittedSameSign += 1;
      else if (predAng > turnThreshold) turnSummary.rightPredictedWrongSign += 1;
      else turnSummary.rightPredictedNearZero += 1;
    } else if (Math.abs(expertAng) < straightThreshold) {
      turnSummary.expertStraight += 1;
      if (Math.abs(predAng) < turnThreshold) turnSummary.straightPredictedAsStraight += 1;
      else turnSummary.straightPredictedAsTurn += 1;
    }
  }

  return { channelMetrics, turnSummary };
}

function printDiagnostics({ channelMetrics, turnSummary }) {
  console.log('');
  console.log('=== Per-channel validation metrics (denormalized units) ===');
  for (const m of channelMetrics) {
    console.log(
      `  ${m.key.padEnd(11)} RMSE=${formatNumber(m.rmse)}  ` +
        `baseline_RMSE=${formatNumber(m.baselineRmse)}  ` +
        `R²=${formatNumber(m.r2, 3)}`
    );
  }

  console.log('');
  console.log(
    `=== Angular behavior on validation set (turn threshold |angular| > ${turnSummary.threshold}) ===`
  );
  const leftTotal = turnSummary.expertLeft;
  const rightTotal = turnSummary.expertRight;
  const straightTotal = turnSummary.expertStraight;
  const safeRatio = (n, d) => (d > 0 ? n / d : NaN);

  console.log(
    `  Expert LEFT  turns (n=${leftTotal}):  ` +
      `correct=${turnSummary.leftCommittedSameSign} (${formatPercent(safeRatio(turnSummary.leftCommittedSameSign, leftTotal))})  ` +
      `under-reacted=${turnSummary.leftPredictedNearZero}  ` +
      `wrong-direction=${turnSummary.leftPredictedWrongSign}`
  );
  console.log(
    `  Expert RIGHT turns (n=${rightTotal}): ` +
      `correct=${turnSummary.rightCommittedSameSign} (${formatPercent(safeRatio(turnSummary.rightCommittedSameSign, rightTotal))})  ` +
      `under-reacted=${turnSummary.rightPredictedNearZero}  ` +
      `wrong-direction=${turnSummary.rightPredictedWrongSign}`
  );
  console.log(
    `  Expert STRAIGHT (n=${straightTotal}, |angular|<${turnSummary.straightThreshold}): ` +
      `kept-straight=${turnSummary.straightPredictedAsStraight} (${formatPercent(safeRatio(turnSummary.straightPredictedAsStraight, straightTotal))})  ` +
      `false-turn=${turnSummary.straightPredictedAsTurn}`
  );
  console.log('');
}

async function main() {
  const { csvArgs, mirrorAugmentation, smoothingWindow } = parseCliArgs(process.argv);
  const csvPaths = resolveCsvPaths(csvArgs);
  await tf.setBackend('cpu');
  await tf.ready();

  console.log('TensorFlow.js version:', tf.version.tfjs);
  console.log('Backend:', tf.getBackend());
  console.log(`Training on ${csvPaths.length} CSV file(s):`);
  for (const p of csvPaths) {
    console.log(`  - ${p}`);
  }
  console.log(`Feature layout (${FEATURE_KEYS.length}):`, FEATURE_KEYS.join(', '));
  console.log(`Target layout  (${TARGET_KEYS.length}):`, TARGET_KEYS.join(', '));
  console.log(
    `Label smoothing: ${smoothingWindow > 1 ? `centered moving average, window=${smoothingWindow}` : 'disabled'}`
  );
  console.log(`Mirror augmentation: ${mirrorAugmentation ? 'ENABLED (training set only)' : 'disabled'}`);

  const { featureRows, targetRows, perFile } = parseCsvFiles(csvPaths, smoothingWindow);
  console.log('Per-file row counts:');
  for (const summary of perFile) {
    const fileLabel = path.basename(summary.filePath);
    console.log(
      `  ${fileLabel}: kept=${summary.kept} dropped_nonfinite=${summary.droppedNonFinite} dropped_missing_waypoints=${summary.droppedMissingWaypoints}`
    );
  }
  console.log(`Combined: ${featureRows.length} valid rows with waypoint labels`);

  const indices = shuffledIndices(featureRows.length);
  const splitIndex = Math.max(1, Math.floor(indices.length * TRAIN_RATIO));
  const trainIndices = indices.slice(0, splitIndex);
  const valIndices = indices.slice(splitIndex);
  if (valIndices.length === 0) {
    throw new Error('Validation split is empty. Record more data.');
  }

  let trainFeaturesRaw = splitByIndices(featureRows, trainIndices);
  let trainTargetsRaw = splitByIndices(targetRows, trainIndices);
  const valFeaturesRaw = splitByIndices(featureRows, valIndices);
  const valTargetsRaw = splitByIndices(targetRows, valIndices);

  const trainRowsBeforeAug = trainFeaturesRaw.length;
  if (mirrorAugmentation) {
    ({ featureRows: trainFeaturesRaw, targetRows: trainTargetsRaw } = applyMirrorAugmentation(
      trainFeaturesRaw,
      trainTargetsRaw
    ));
    console.log(
      `Train set after mirror augmentation: ${trainRowsBeforeAug} -> ${trainFeaturesRaw.length} rows ` +
        `(validation kept at ${valFeaturesRaw.length} rows of real data)`
    );
  }

  const featureStats = computeStats(trainFeaturesRaw);
  const targetStats = computeStats(trainTargetsRaw);
  const trainFeatures = normalizeRows(trainFeaturesRaw, featureStats);
  const valFeatures = normalizeRows(valFeaturesRaw, featureStats);
  const trainTargets = normalizeRows(trainTargetsRaw, targetStats);
  const valTargets = normalizeRows(valTargetsRaw, targetStats);

  const xTrain = tf.tensor2d(trainFeatures);
  const yTrain = tf.tensor2d(trainTargets);
  const xVal = tf.tensor2d(valFeatures);
  const yVal = tf.tensor2d(valTargets);

  const model = tf.sequential();
  model.add(tf.layers.dense({ units: 128, activation: 'relu', inputShape: [FEATURE_KEYS.length] }));
  model.add(tf.layers.dropout({ rate: 0.2 }));
  model.add(tf.layers.dense({ units: 64, activation: 'relu' }));
  model.add(tf.layers.dense({ units: TARGET_KEYS.length }));

  model.compile({
    optimizer: tf.train.adam(1e-3),
    loss: 'meanSquaredError',
    metrics: ['mse']
  });

  await model.fit(xTrain, yTrain, {
    epochs: EPOCHS,
    batchSize: BATCH_SIZE,
    validationData: [xVal, yVal],
    callbacks: {
      onEpochEnd: async (epoch, logs) => {
        if ((epoch + 1) % 10 === 0 || epoch === 0) {
          console.log(
            `Epoch ${epoch + 1}/${EPOCHS} loss=${logs.loss.toFixed(6)} val_loss=${logs.val_loss.toFixed(6)}`
          );
        }
      }
    }
  });

  const diagnostics = await computeValidationDiagnostics({
    model,
    valFeaturesNormalized: valFeatures,
    valTargetsRaw,
    trainTargetsRaw,
    targetStats
  });
  printDiagnostics(diagnostics);

  await saveModelArtifacts(model, OUTPUT_MODEL_DIR);

  const metadata = {
    csvPaths,
    perFile,
    numWaypoints: NUM_WAYPOINTS,
    featureKeys: FEATURE_KEYS,
    targetKeys: TARGET_KEYS,
    featureLayout: {
      pose: { keys: POSE_KEYS, frame: 'world' },
      waypoints: {
        countPerSample: NUM_WAYPOINTS,
        frame: 'body',
        derivation:
          'For each future waypoint (wp_x, wp_y) in world coords, compute ' +
          'dx = wp_x - x, dy = wp_y - y, then rotate by -yaw: ' +
          'dx_body =  cos(yaw)*dx + sin(yaw)*dy, ' +
          'dy_body = -sin(yaw)*dx + cos(yaw)*dy.'
      }
    },
    targetLayout: {
      keys: TARGET_KEYS,
      description:
        'Direct velocity command predicted by the model. Clamp to the ' +
        'robot velocity limits (e.g. ±0.3 m/s linear, ±1.0 rad/s angular) ' +
        'before sending to the vehicle.',
      labelSmoothing: {
        method: smoothingWindow > 1 ? 'centered_moving_average' : 'none',
        window: smoothingWindow,
        appliedPerCsv: true,
        rationale:
          'Expert WASD commands are bang-bang (e.g. -0.5/0/+0.5 only); ' +
          'a centered moving average converts the keypress noise into a ' +
          'continuous target the regression model can actually express, ' +
          'and produces smoother motion at deployment.'
      }
    },
    normalization: {
      features: featureStats,
      targets: targetStats
    },
    split: {
      trainRowsRealData: trainRowsBeforeAug,
      trainRowsAfterAugmentation: trainFeaturesRaw.length,
      validationRows: valIndices.length,
      mirrorAugmentation
    },
    validationDiagnostics: diagnostics
  };
  fs.mkdirSync(OUTPUT_MODEL_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUTPUT_MODEL_DIR, 'training-metadata.json'), JSON.stringify(metadata, null, 2));
  console.log(`Saved model artifacts to ${OUTPUT_MODEL_DIR}`);

  tf.dispose([xTrain, yTrain, xVal, yVal]);
}

main().catch((err) => {
  console.error('Training failed:', err);
  process.exit(1);
});
