const fs = require('node:fs/promises');
const path = require('node:path');

function formatPct(value) {
  return `${(value * 100).toFixed(2)}%`;
}

async function readMetrics(filePath) {
  const raw = await fs.readFile(path.resolve(filePath), 'utf8');
  return JSON.parse(raw);
}

function summarizeConfusions(matrix, labels) {
  const confusions = [];
  for (let actual = 0; actual < matrix.length; actual += 1) {
    for (let predicted = 0; predicted < matrix.length; predicted += 1) {
      if (actual === predicted) continue;
      const count = matrix[actual][predicted];
      if (count > 0) confusions.push({ actual: labels[actual], predicted: labels[predicted], count });
    }
  }
  confusions.sort((a, b) => b.count - a.count);
  return confusions;
}

async function main() {
  const [runAPath, runBPath, runALabel = 'runA', runBLabel = 'runB'] = process.argv.slice(2);
  if (!runAPath || !runBPath) {
    throw new Error(
      'Usage: node ml/compare-runs.js runA/metrics.json runB/metrics.json [runALabel] [runBLabel]'
    );
  }

  const [a, b] = await Promise.all([readMetrics(runAPath), readMetrics(runBPath)]);
  const labels = Object.keys(a.perClass);

  console.log(`Accuracy ${runALabel}: ${formatPct(a.testAccuracy)}`);
  console.log(`Accuracy ${runBLabel}: ${formatPct(b.testAccuracy)}`);
  console.log(`Delta (${runBLabel} - ${runALabel}): ${formatPct(b.testAccuracy - a.testAccuracy)}`);

  const report = {
    runA: {
      name: runALabel,
      testAccuracy: a.testAccuracy,
      confusionMatrix: a.confusionMatrix,
      topConfusions: summarizeConfusions(a.confusionMatrix, labels).slice(0, 3)
    },
    runB: {
      name: runBLabel,
      testAccuracy: b.testAccuracy,
      confusionMatrix: b.confusionMatrix,
      topConfusions: summarizeConfusions(b.confusionMatrix, labels).slice(0, 3)
    }
  };

  const outPath = path.resolve(process.cwd(), 'ml', 'comparison-report.json');
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`Saved comparison report: ${outPath}`);
}

main().catch((error) => {
  console.error('Comparison failed:', error.message);
  process.exit(1);
});
