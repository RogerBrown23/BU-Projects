# Driving-Policy Training

This package trains a TensorFlow.js driving policy from `limo_data.csv` and
saves model artifacts for deployment. The model maps the car's current pose
plus a short window of upcoming waypoints directly to a velocity command, so
no PID stage is needed at inference time.

## Model I/O

**Inputs (9 floats):**

| Index | Name | Description |
|------:|------|-------------|
| 0     | `x`           | Current world-frame X position (m) |
| 1     | `y`           | Current world-frame Y position (m) |
| 2     | `yaw`         | Current heading (rad) |
| 3, 4  | `wp1_dx_body`, `wp1_dy_body` | 1st upcoming waypoint, body frame (m) |
| 5, 6  | `wp2_dx_body`, `wp2_dy_body` | 2nd upcoming waypoint, body frame (m) |
| 7, 8  | `wp3_dx_body`, `wp3_dy_body` | 3rd upcoming waypoint, body frame (m) |

The body-frame transform is:

```
dx_world = wp_x - x
dy_world = wp_y - y
dx_body  =  cos(yaw) * dx_world + sin(yaw) * dy_world
dy_body  = -sin(yaw) * dx_world + cos(yaw) * dy_world
```

**Outputs (2 floats):**

| Index | Name | Description |
|------:|------|-------------|
| 0     | `linear_vel`  | Forward velocity command (m/s) |
| 1     | `angular_vel` | Yaw-rate command (rad/s)       |

Clamp these to the robot's safety limits before sending (default in the data
collection scripts: ±0.3 m/s linear, ±1.0 rad/s angular).

## Run

```bash
npm install
npm run train
```

With no arguments the trainer:

1. Loads `../limo_data.csv` if it exists, otherwise
2. Auto-discovers every `../limo_data*.csv` file (e.g. `limo_data1.csv`,
   `limo_data2.csv`, `limo_data3.csv`) and concatenates their rows.

You can also pass explicit paths to control which trials to train on:

```bash
node train-waypoint-model.js ../limo_data1.csv ../limo_data2.csv ../limo_data3.csv
```

## Combining trial runs

Each CSV row carries its own self-contained label (current pose plus the next
3 upcoming waypoints from *that* trial's pose buffer), so concatenating
multiple trial CSVs is safe — there's no cross-trial waypoint leakage. More
expert demonstrations almost always help imitation learning, so default to
training on **all** clean trial recordings.

The default split is a random 80/20 over the combined rows. Per-file row
counts (kept vs. dropped for missing waypoints / non-finite values) are
printed before training and saved into `training-metadata.json`, so you can
spot if one trial contributed far less data than expected.

If you want to estimate generalization to a fresh run of the course, train
without one trial and re-run with that trial's CSV as a manual sanity check:

```bash
# Train on trials 1 & 2
node train-waypoint-model.js ../limo_data1.csv ../limo_data2.csv
# (then evaluate the saved model against ../limo_data3.csv from your inference code)
```

## Label smoothing (default ON, window=7)

Expert commands recorded with WASD keyboard control are bang-bang: at any
given frame, `linear_vel ∈ {0, 0.15}` and `angular_vel ∈ {-0.5, 0, +0.5}`.
Identical (or near-identical) input states therefore appear with very
different labels depending on whether a key happened to be pressed that
frame, which forces an MSE regressor to predict the average — typically
under-reacting on turns.

The trainer applies a centered moving-average smoother to `linear_vel` and
`angular_vel` *per CSV* (so trial boundaries are not blurred together)
before training. With the default `window=7` and ~20 Hz logging, this
roughly corresponds to a 350 ms low-pass filter — enough to bridge the
keypress gaps inside a sustained turn while still preserving the actual
turn onset/offset.

Tunable via:

```bash
# Default (window=7)
node train-waypoint-model.js

# Stronger smoothing (1 second @ 20 Hz)
node train-waypoint-model.js --smoothing-window=21

# No smoothing (regress on raw bang-bang labels)
node train-waypoint-model.js --no-smoothing
```

The smoothed sequence is what both the training and the validation halves
see, so the diagnostic block always reports performance against the same
target distribution the model was trained on.

## Mirror augmentation (default ON)

Course recordings are usually asymmetric — for example, a course with mostly
right turns will produce ~10× more right-turn examples than left-turn ones.
Without correction the model learns "when in doubt, regress toward straight"
and under-reacts on the under-represented direction.

By default, every training row is mirrored across the world's `y=0` axis:

| Quantity        | Mirrored value |
|-----------------|----------------|
| `x`             | `x`            |
| `y`             | `-y`           |
| `yaw`           | `-yaw`         |
| `wp{i}_dx_body` | `wp{i}_dx_body` |
| `wp{i}_dy_body` | `-wp{i}_dy_body` |
| `linear_vel`    | `linear_vel`   |
| `angular_vel`   | `-angular_vel` |

Mirroring is applied **only after the train/validation split**, so validation
metrics still reflect performance on real (un-mirrored) data. Disable with
`--no-mirror` if you'd rather train on the raw distribution:

```bash
node train-waypoint-model.js --no-mirror
node train-waypoint-model.js --no-mirror ../limo_data1.csv ../limo_data2.csv
```

## Reading the validation diagnostics

After training, the script prints two blocks of metrics in physical units:

```
=== Per-channel validation metrics (denormalized units) ===
  linear_vel  RMSE=0.0123  baseline_RMSE=0.0454  R²=0.926
  angular_vel RMSE=0.1942  baseline_RMSE=0.3120  R²=0.612

=== Angular behavior on validation set (turn threshold |angular| > 0.25) ===
  Expert LEFT  turns (n=6):  correct=4 (66.7%)  under-reacted=2  wrong-direction=0
  Expert RIGHT turns (n=63): correct=51 (81.0%) under-reacted=11 wrong-direction=1
  Expert STRAIGHT (n=193, |angular|<0.05): kept-straight=187 (96.9%)  false-turn=6
```

How to read them:

- **Per-channel RMSE** is the average error in physical units (m/s for
  `linear_vel`, rad/s for `angular_vel`). Compare to `baseline_RMSE`, which
  is what you'd get by always predicting the training mean. **R² > 0** means
  the model beats the constant-mean baseline; closer to 1 is better.
- **Turn behavior** counts validation rows where the expert clearly
  committed to a turn (`|angular| > 0.25`) versus drove straight
  (`|angular| < 0.05`). For each bucket it reports whether the model
  responded with a turn in the same direction, under-reacted (predicted near
  zero), or picked the wrong direction.
- A healthy model has RMSE well under baseline on both channels, ≥70% same-
  direction accuracy on each turn direction, and >90% kept-straight on
  straight rows. If under-reaction dominates, you probably need more turn
  data or stronger augmentation.

The same diagnostics are saved into `training-metadata.json` for downstream
analysis.

## Output

Model artifacts are written to:

`artifacts/waypoint-model/`

This folder includes:

- `model.json`
- `weights.bin`
- `training-metadata.json` — feature/target layout, world→body transform
  description, and the per-channel mean/std used for normalization. Inference
  code must apply the **same** normalization (subtract mean, divide by std on
  inputs; multiply by std and add mean on outputs).

## Inference checklist

1. Read the current pose `(x, y, yaw)` from MoCap.
2. Look up the next 3 waypoints on your route in world coordinates.
3. Convert each waypoint to body frame using the formula above.
4. Concatenate `[x, y, yaw, wp1_dx_body, wp1_dy_body, ..., wp3_dx_body, wp3_dy_body]`.
5. Normalize with `featureStats` from `training-metadata.json`.
6. `model.predict(...)` → 2-vector of normalized velocities.
7. Denormalize with `targetStats`.
8. Clamp to velocity limits and send `(linear_vel, angular_vel)` to the LIMO.
