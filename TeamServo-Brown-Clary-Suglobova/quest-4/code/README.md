# Code

End-to-end pipeline for the imitation-learning driving policy:
**collect expert demos → train policy → drive the car**.

## Files

| Path | Purpose |
|------|---------|
| `data_collection.py` | Drive the LIMO with WASD over MQTT/TCP and log pose, expert commands, and future waypoints to `limo_data*.csv`. |
| `data_coll_pynput.py` | Same idea using `pynput` for non-blocking key reads (and optional LiDAR — unused by the current model). |
| `limo_data{1,2,3}.csv` | Three trial runs of the obstacle course. |
| `waypoint-model-training/` | Node.js / TensorFlow.js trainer. See its `README.md` for details. |
| `drive_with_model.py` | Loads the trained model and drives the LIMO along a reference trajectory. |

## Quick start

```bash
# 1. Collect more data if needed (writes to limo_data.csv)
python3 data_collection.py

# 2. Train the policy on all collected trials
cd waypoint-model-training
npm install
npm run train

# 3. Drive the car using the trained policy
cd ..
python3 drive_with_model.py --dry-run     # preview commands without sending them
python3 drive_with_model.py                # full deployment
```

## Driving the car

`drive_with_model.py` is the deployment script. It uses the same MQTT pose
subscription and TCP command channel as `data_collection.py`, plus:

- A **reference trajectory** loaded from any `limo_data*.csv` (auto-discovers
  the first one if you don't pass `--route-csv`). Only the `(x, y)` columns
  are used — these *are* the expert's recorded path. The script uses them
  as a route to follow, ignoring the recorded velocity commands.
- A **forward-only nearest-point search**: at every tick, find the closest
  point on the reference trajectory to the car's current pose, then look
  ahead 5/10/15 indices (matching the `WAYPOINT_SPACING` and `NUM_WAYPOINTS`
  used during data collection). These three world-frame waypoints are
  transformed into the car's body frame and fed to the model alongside the
  current pose.
- **Pure-numpy inference**: the trained MLP is small enough that we don't
  need TensorFlow as a runtime dependency on the LIMO side; the script
  parses `model.json` + `weights.bin` and runs the forward pass with numpy.

Useful flags:

| Flag | Default | What it does |
|------|---------|--------------|
| `--route-csv` | first `limo_data*.csv` | Reference trajectory to follow. |
| `--model-dir` | `waypoint-model-training/artifacts/waypoint-model` | Where to load `model.json`, `weights.bin`, `training-metadata.json` from. |
| `--rate` | `20` Hz | Control loop rate. Match the data collection rate. |
| `--speed-scale` | `1.0` | Multiplier on predicted `linear_vel`. Set to `0.5` for cautious first runs. |
| `--steering-gain` | `1.0` | Multiplier on predicted `angular_vel`. **Raise this (e.g. `2.0`–`4.0`) if the car under-reacts on turns** — the trained model learns smoothed targets that are smaller in magnitude than the raw bang-bang keypresses. |
| `--max-linear` | `0.3` m/s | Hard clamp on outgoing linear velocity. |
| `--max-angular` | `1.0` rad/s | Hard clamp on outgoing angular velocity. |
| `--max-deviation` | `0.6` m | Stop the robot if it drifts farther than this from the reference path. |
| `--pose-timeout` | `0.5` s | Stop the robot if MoCap pose hasn't updated this recently. |
| `--dry-run` | off | Print predictions but don't send commands. Use to verify the pipeline before powering the car. |

The robot stops on:
- ESC or Ctrl+C
- Reaching the end of the reference trajectory
- Drifting farther than `--max-deviation` from the reference
- MoCap pose going stale

## Tuning the steering gain

Because labels are smoothed during training (centered window of 7 by default),
the model's turn outputs are roughly 1/3 to 1/2 the magnitude of the raw
bang-bang expert commands. On a real run you usually need
`--steering-gain` somewhere between `1.5` and `4.0`. Procedure:

1. Start with `--dry-run --speed-scale=0.5` and watch the printed
   `model=(...)` column on a known turn — note the predicted angular value.
2. Compare to roughly `±0.5` rad/s if you want expert-strength turning.
3. Pick `--steering-gain ≈ 0.5 / |predicted_at_turn|`.
4. Run for real with low `--speed-scale` first; raise it once the
   trajectory looks correct.
