const fs = require('node:fs/promises');
const path = require('node:path');
const tf = require('@tensorflow/tfjs');

function arrayBufferToBase64(arrayBuffer) {
  return Buffer.from(arrayBuffer).toString('base64');
}

function base64ToArrayBuffer(value) {
  return Uint8Array.from(Buffer.from(value, 'base64')).buffer;
}

async function saveModelArtifacts(model, outputDir) {
  await fs.mkdir(outputDir, { recursive: true });

  let artifacts = null;
  await model.save(
    tf.io.withSaveHandler(async (modelArtifacts) => {
      artifacts = modelArtifacts;
      return {
        modelArtifactsInfo: {
          dateSaved: new Date(),
          modelTopologyType: 'JSON',
          modelTopologyBytes: JSON.stringify(modelArtifacts.modelTopology).length,
          weightSpecsBytes: JSON.stringify(modelArtifacts.weightSpecs).length,
          weightDataBytes: modelArtifacts.weightData ? modelArtifacts.weightData.byteLength : 0
        }
      };
    })
  );

  if (!artifacts) {
    throw new Error('Model artifacts were not produced by save handler.');
  }

  const payload = {
    modelTopology: artifacts.modelTopology,
    weightSpecs: artifacts.weightSpecs,
    weightDataBase64: arrayBufferToBase64(artifacts.weightData),
    format: artifacts.format || 'layers-model',
    generatedBy: artifacts.generatedBy || 'quest-3-ml',
    convertedBy: artifacts.convertedBy || null
  };

  const outPath = path.join(outputDir, 'model-artifacts.json');
  await fs.writeFile(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return outPath;
}

async function loadModelArtifacts(modelArtifactsPath) {
  const raw = await fs.readFile(modelArtifactsPath, 'utf8');
  const payload = JSON.parse(raw);

  const ioHandler = tf.io.fromMemory({
    modelTopology: payload.modelTopology,
    weightSpecs: payload.weightSpecs,
    weightData: base64ToArrayBuffer(payload.weightDataBase64),
    format: payload.format,
    generatedBy: payload.generatedBy,
    convertedBy: payload.convertedBy
  });

  return tf.loadLayersModel(ioHandler);
}

module.exports = {
  saveModelArtifacts,
  loadModelArtifacts
};
