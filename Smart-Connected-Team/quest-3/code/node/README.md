# Quest 3 Node + ML Pipeline

This folder now contains the full accelerometer activity-classification pipeline for Quest 3.

## Data Contract

- CSV header must be exactly: `X,Y,Z,Activity`
- `Activity` values must be one of: `stationary`, `walking`, `running`
- No timestamp column is used for model training

## Train the Model

```bash
npm run train:activity -- --data /Users/kseniasuglobova/esp-idf/EC444/TeamServo-Brown-Clary-Suglobova/quest-3/code/node/dataset.csv --out ml/artifacts --window 20 --stride 10 --epochs 50 --batch 32
```

Training writes:
- `ml/artifacts/model-artifacts.json`
- `ml/artifacts/metadata.json`
- `ml/artifacts/metrics.json`

## Run Dashboard + UDP + Live Inference

```bash
npm start
```

Runtime behavior:
- Receives UDP accelerometer samples on `0.0.0.0:3333`
- Streams sensor values to CanvasJS dashboard via Socket.IO
- If model artifacts exist, emits live `prediction` events (label + confidence)

## Collect Labeled Dataset

From dashboard controls:
- Select current label (`stationary`, `walking`, `running`)
- Click Start/Stop Recording
- Recording writes rows to `dataset.csv` in `X,Y,Z,Activity` format

## Compare Two Experiment Runs

```bash
npm run compare:runs -- ml/artifacts_wrist/metrics.json ml/artifacts_ankle/metrics.json wrist ankle
```

This writes `ml/comparison-report.json`.

## Failure Case Write-Up

Use `ml/failure-case-template.md` to document one failure case for the report.
