const fs = require('fs');
const path = require('path');
const tf = require('@tensorflow/tfjs');

const MODEL_DIR = path.join(__dirname, 'artifacts', 'waypoint-model');

function loadManual(modelDir) {
  const spec = JSON.parse(fs.readFileSync(path.join(modelDir, 'model.json'), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(modelDir, 'training-metadata.json'), 'utf8'));
  const blob = fs.readFileSync(path.join(modelDir, 'weights.bin'));
  const f32 = new Float32Array(blob.buffer, blob.byteOffset, blob.byteLength / 4);

  const entries = [];
  let offset = 0;
  for (const w of spec.weightsManifest[0].weights) {
    const n = w.shape.reduce((a, b) => a * b, 1);
    entries.push({ name: w.name, shape: w.shape, data: f32.slice(offset, offset + n) });
    offset += n;
  }

  const layers = [];
  for (let i = 0; i < entries.length; i += 2) {
    layers.push({ kernel: entries[i], bias: entries[i + 1] });
  }
  return { layers, meta };
}

function predictManual({ layers, meta }, features) {
  const featMean = meta.normalization.features.mean;
  const featStd  = meta.normalization.features.std;
  const tgtMean  = meta.normalization.targets.mean;
  const tgtStd   = meta.normalization.targets.std;

  let x = features.map((v, i) => (v - featMean[i]) / featStd[i]);

  for (let li = 0; li < layers.length; li++) {
    const { kernel, bias } = layers[li];
    const [inDim, outDim] = kernel.shape;
    const out = new Array(outDim);
    for (let j = 0; j < outDim; j++) {
      let s = bias.data[j];
      for (let i = 0; i < inDim; i++) {
        s += x[i] * kernel.data[i * outDim + j];
      }
      out[j] = s;
    }
    if (li < layers.length - 1) {
      for (let j = 0; j < outDim; j++) if (out[j] < 0) out[j] = 0;
    }
    x = out;
  }

  return x.map((v, i) => v * tgtStd[i] + tgtMean[i]);
}

(async () => {
  await tf.setBackend('cpu');
  await tf.ready();

  const json = JSON.parse(fs.readFileSync(path.join(MODEL_DIR, 'model.json'), 'utf8'));
  const weights = fs.readFileSync(path.join(MODEL_DIR, 'weights.bin'));
  const tfjsModel = await tf.loadLayersModel(tf.io.fromMemory({
    modelTopology: json.modelTopology,
    weightSpecs: json.weightsManifest[0].weights,
    weightData: weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength),
  }));

  const manual = loadManual(MODEL_DIR);

  const samples = [
    [-4.67, -0.14, 0.47, 4.23, -1.99, 4.23, -1.99, 4.23, -1.99],
    [-2.1,   1.2,  -0.3, 0.8, 0.1, 1.6, 0.2, 2.4, 0.3],
    [0, 0, 0, 1.0, 0, 1.5, 0, 2.0, 0],
    [-3.0, 2.0, -1.5, 0.5, 0.5, 1.0, 1.0, 1.5, 1.5],
  ];

  const featMean = manual.meta.normalization.features.mean;
  const featStd  = manual.meta.normalization.features.std;
  const tgtMean  = manual.meta.normalization.targets.mean;
  const tgtStd   = manual.meta.normalization.targets.std;

  console.log('Sample # |  manual prediction        |  TF.js prediction         |  abs diff');
  console.log('---------+---------------------------+---------------------------+---------');
  for (let s = 0; s < samples.length; s++) {
    const feats = samples[s];
    const featNorm = feats.map((v, i) => (v - featMean[i]) / featStd[i]);
    const tfjsOutNorm = await tfjsModel.predict(tf.tensor2d([featNorm])).data();
    const tfjsOut = Array.from(tfjsOutNorm).map((v, i) => v * tgtStd[i] + tgtMean[i]);
    const manOut = predictManual(manual, feats);
    const maxDiff = Math.max(...manOut.map((v, i) => Math.abs(v - tfjsOut[i])));
    console.log(
      `   ${s}     |  [${manOut.map(v => v.toFixed(5)).join(', ')}]  |  ` +
      `[${tfjsOut.map(v => v.toFixed(5)).join(', ')}]  |  ${maxDiff.toExponential(2)}`
    );
  }
})();
