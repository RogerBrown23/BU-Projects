#!/usr/bin/env python3
"""
Drive the LIMO using the trained imitation-learning policy.

At every tick:
  1. Read current pose (x, y, yaw) from MoCap (MQTT).
  2. Find the closest point on a reference-trajectory CSV to the current pose.
  3. Take the next 3 waypoints from the reference (indices +5, +10, +15),
     transform them into the car's body frame.
  4. Feed [x, y, yaw, wp1_dx, wp1_dy, wp2_dx, wp2_dy, wp3_dx, wp3_dy] through
     the trained policy network (loaded from model.json + weights.bin).
  5. Denormalize, clamp, optionally scale, and send (linear, angular) to
     the LIMO over the same TCP socket used during data collection.

The script does not depend on TensorFlow — the network is small enough that
a pure-numpy forward pass is faster to load and easier to deploy.

Safety knobs (all exposed via CLI flags):
  --max-linear / --max-angular   hard clamps on outgoing commands
  --speed-scale / --steering-gain   per-channel multipliers (e.g. boost
                                    angular if the model under-reacts)
  --max-deviation                 stop if the car drifts farther than this
                                  from the reference trajectory (m)
  --pose-timeout                  stop if MoCap pose is older than this (s)
  --dry-run                       print predictions without sending commands
  ESC                             stop immediately
  Ctrl+C                          stop immediately
"""

import argparse
import csv
import json
import math
import socket
import sys
import threading
import time
from pathlib import Path

import numpy as np
import paho.mqtt.client as mqtt
from pynput import keyboard

DEFAULT_BROKER = "rasticvm.internal"
DEFAULT_LIMO = "155"
DEFAULT_IP = "172.16.1.139"
DEFAULT_PORT = 12345
DEFAULT_MQTT_PORT = 1883
DEFAULT_TOPIC_PREFIX = "rb"

MAX_LINEAR_VEL = 0.3
MAX_ANGULAR_VEL = 1.0

NUM_WAYPOINTS = 3
WAYPOINT_SPACING = 5

DEFAULT_MODEL_DIR = Path(__file__).resolve().parent / "waypoint-model-training" / "artifacts" / "waypoint-model"


def clamp(value, low, high):
    return max(low, min(high, value))


class LimoClient:
    """TCP client for sending (linear, angular) commands to the LIMO."""

    def __init__(self, host, port):
        self.host = host
        self.port = port
        self.sock = None

    def connect(self):
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.sock.connect((self.host, self.port))
        print(f"Connected to LIMO at {self.host}:{self.port}")

    def send_command(self, linear_vel, angular_vel):
        if self.sock is None:
            raise RuntimeError("Socket is not connected")
        linear_vel = clamp(linear_vel, -MAX_LINEAR_VEL, MAX_LINEAR_VEL)
        angular_vel = clamp(angular_vel, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL)
        self.sock.sendall(f"{linear_vel:.4f},{angular_vel:.4f}\n".encode())

    def close(self):
        if self.sock is not None:
            self.sock.close()
            self.sock = None


class MQTTPoseSubscriber:
    """Subscribes to MoCap pose updates over MQTT for one LIMO."""

    def __init__(self, broker, port, topic_prefix, limo_number, origin_x, origin_y):
        self.origin_x = origin_x
        self.origin_y = origin_y
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        self.client.on_connect = lambda c, u, f, rc, p=None: c.subscribe(f"{topic_prefix}/limo{limo_number}")
        self.client.on_message = self._on_message
        self.client.connect(broker, port, 60)

        self.lock = threading.Lock()
        self.x = self.y = self.yaw = None
        self.last_update = 0.0

    def _on_message(self, client, userdata, msg):
        try:
            data = json.loads(msg.payload.decode())
            pos = data.get("pos", [])
            rot = data.get("rot", [])
            if len(pos) < 3 or len(rot) < 4:
                return
            qx, qy, qz, qw = rot[:4]
            yaw = math.atan2(2.0 * (qw * qy + qx * qz), 1.0 - 2.0 * (qy * qy + qz * qz))
            with self.lock:
                self.x = pos[0] - self.origin_x
                self.y = pos[2] - self.origin_y
                self.yaw = yaw
                self.last_update = time.time()
        except Exception:
            pass

    def connect(self):
        self.client.loop_start()

    def stop(self):
        self.client.loop_stop()
        self.client.disconnect()

    def get_pose(self):
        with self.lock:
            if self.x is None:
                return None
            return self.x, self.y, self.yaw, time.time() - self.last_update


class PolicyModel:
    """
    Pure-numpy inference for the trained MLP saved by the TF.js trainer.

    The network is a stack of dense layers with ReLU on the hidden layers and
    a linear output. Dropout layers are no-ops at inference time. Inputs and
    outputs are normalized using the per-channel mean/std stored in
    `training-metadata.json`.
    """

    def __init__(self, model_dir):
        model_dir = Path(model_dir)
        with open(model_dir / "model.json") as f:
            spec = json.load(f)
        with open(model_dir / "training-metadata.json") as f:
            meta = json.load(f)

        weights_blob = np.fromfile(model_dir / "weights.bin", dtype=np.float32)
        weight_specs = spec["weightsManifest"][0]["weights"]

        weights_in_order = []
        offset = 0
        for w in weight_specs:
            shape = tuple(w["shape"])
            count = int(np.prod(shape))
            weights_in_order.append((w["name"], weights_blob[offset:offset + count].reshape(shape)))
            offset += count
        if offset != len(weights_blob):
            raise RuntimeError(
                f"weights.bin size mismatch: parsed {offset} floats, file has {len(weights_blob)}"
            )

        if len(weights_in_order) % 2 != 0:
            raise RuntimeError(
                f"Expected (kernel, bias) pairs in weight manifest, got {len(weights_in_order)} entries"
            )

        self.layers = []
        for kernel_entry, bias_entry in zip(weights_in_order[0::2], weights_in_order[1::2]):
            if not kernel_entry[0].endswith("/kernel") or not bias_entry[0].endswith("/bias"):
                raise RuntimeError(
                    f"Unexpected weight ordering: {kernel_entry[0]} then {bias_entry[0]}"
                )
            self.layers.append((kernel_entry[1], bias_entry[1]))

        self.feature_keys = meta["featureKeys"]
        self.target_keys = meta["targetKeys"]
        self.num_waypoints = meta["numWaypoints"]
        self.feat_mean = np.asarray(meta["normalization"]["features"]["mean"], dtype=np.float32)
        self.feat_std = np.asarray(meta["normalization"]["features"]["std"], dtype=np.float32)
        self.tgt_mean = np.asarray(meta["normalization"]["targets"]["mean"], dtype=np.float32)
        self.tgt_std = np.asarray(meta["normalization"]["targets"]["std"], dtype=np.float32)

        self.expected_input_dim = self.feat_mean.shape[0]
        self.expected_output_dim = self.tgt_mean.shape[0]

    def predict(self, features):
        x = (np.asarray(features, dtype=np.float32) - self.feat_mean) / self.feat_std
        for i, (kernel, bias) in enumerate(self.layers):
            x = x @ kernel + bias
            if i < len(self.layers) - 1:
                np.maximum(x, 0, out=x)
        return x * self.tgt_std + self.tgt_mean


class RouteFollower:
    """
    Loads (x, y) from a reference-trajectory CSV and answers two queries:
      - closest_index(x, y): forward-only nearest point on the reference path
      - lookahead(index): the next NUM_WAYPOINTS reference positions (world frame)
    Forward-only search guarantees monotonic progress; the car cannot "snap
    back" to an earlier section of the recorded route.
    """

    def __init__(self, csv_path, num_waypoints=NUM_WAYPOINTS, spacing=WAYPOINT_SPACING):
        self.num_waypoints = num_waypoints
        self.spacing = spacing
        self.csv_path = Path(csv_path)

        positions = []
        with open(self.csv_path, newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                try:
                    x = float(row["x"])
                    y = float(row["y"])
                except (KeyError, ValueError, TypeError):
                    continue
                positions.append((x, y))

        if len(positions) <= num_waypoints * spacing:
            raise RuntimeError(
                f"Route too short: {self.csv_path} has only {len(positions)} positions, "
                f"need more than {num_waypoints * spacing}"
            )

        self.positions = np.asarray(positions, dtype=np.float32)
        self.last_index = 0

    def __len__(self):
        return len(self.positions)

    def closest_index(self, x, y):
        ahead = self.positions[self.last_index:]
        dx = ahead[:, 0] - x
        dy = ahead[:, 1] - y
        d2 = dx * dx + dy * dy
        best_local = int(np.argmin(d2))
        index = self.last_index + best_local
        self.last_index = index
        return index, math.sqrt(float(d2[best_local]))

    def lookahead(self, index):
        last_valid = len(self.positions) - 1
        result = []
        for i in range(1, self.num_waypoints + 1):
            target = min(index + i * self.spacing, last_valid)
            result.append(self.positions[target])
        return result

    def reached_end(self, index):
        return index >= len(self.positions) - self.num_waypoints * self.spacing


def world_waypoints_to_body_frame(x, y, yaw, waypoints_world):
    cos_y = math.cos(yaw)
    sin_y = math.sin(yaw)
    out = []
    for wx, wy in waypoints_world:
        dx = float(wx) - x
        dy = float(wy) - y
        out.extend([cos_y * dx + sin_y * dy, -sin_y * dx + cos_y * dy])
    return out


def autodiscover_route_csv(here):
    candidates = sorted(p for p in here.glob("limo_data*.csv"))
    if not candidates:
        raise FileNotFoundError(
            f"No limo_data*.csv found in {here}. Pass --route-csv explicitly."
        )
    return candidates[0]


def parse_args():
    here = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)

    parser.add_argument("--broker", default=DEFAULT_BROKER)
    parser.add_argument("--limo", default=DEFAULT_LIMO)
    parser.add_argument("--ip", default=DEFAULT_IP)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--mqtt-port", type=int, default=DEFAULT_MQTT_PORT)
    parser.add_argument("--origin-x", type=float, default=0.0)
    parser.add_argument("--origin-y", type=float, default=0.0)

    parser.add_argument("--model-dir", type=Path, default=DEFAULT_MODEL_DIR,
                        help="Directory containing model.json, weights.bin, training-metadata.json")
    parser.add_argument("--route-csv", type=Path, default=None,
                        help="Reference trajectory CSV (defaults to first limo_data*.csv next to this script)")

    parser.add_argument("--rate", type=float, default=20.0,
                        help="Control loop rate in Hz (default: 20, matches data collection rate)")
    parser.add_argument("--speed-scale", type=float, default=1.0,
                        help="Multiplier applied to predicted linear_vel before clamping")
    parser.add_argument("--steering-gain", type=float, default=1.0,
                        help="Multiplier applied to predicted angular_vel before clamping; raise if model under-reacts on turns")
    parser.add_argument("--max-linear", type=float, default=MAX_LINEAR_VEL)
    parser.add_argument("--max-angular", type=float, default=MAX_ANGULAR_VEL)
    parser.add_argument("--max-deviation", type=float, default=0.6,
                        help="Abort if the car is farther than this (m) from the reference trajectory")
    parser.add_argument("--pose-timeout", type=float, default=0.5,
                        help="Stop the robot if MoCap pose is older than this (s)")
    parser.add_argument("--dry-run", action="store_true",
                        help="Compute and print commands, but do not send them to the LIMO")

    args = parser.parse_args()
    if args.route_csv is None:
        args.route_csv = autodiscover_route_csv(here)
    return args


def main():
    args = parse_args()

    print(f"Loading model from {args.model_dir}")
    model = PolicyModel(args.model_dir)
    print(
        f"Model expects {model.expected_input_dim} inputs ({model.feature_keys}) "
        f"and outputs {model.expected_output_dim} ({model.target_keys})"
    )

    print(f"Loading reference route from {args.route_csv}")
    route = RouteFollower(args.route_csv)
    print(f"Route has {len(route)} positions")

    client = LimoClient(args.ip, args.port)
    mocap = MQTTPoseSubscriber(
        args.broker, args.mqtt_port, DEFAULT_TOPIC_PREFIX,
        args.limo, args.origin_x, args.origin_y,
    )

    stop_requested = threading.Event()

    def on_press(key):
        if key == keyboard.Key.esc:
            stop_requested.set()
            return False
    listener = keyboard.Listener(on_press=on_press)
    listener.start()

    period = 1.0 / args.rate
    iteration = 0
    stop_reason = None

    try:
        if not args.dry_run:
            client.connect()
        else:
            print("DRY-RUN: skipping LIMO TCP connection")
        mocap.connect()
        print(f"Driving at {args.rate:.1f} Hz — ESC or Ctrl+C to stop")

        t_start = time.time()
        while not stop_requested.is_set():
            t_loop = time.time()
            iteration += 1

            pose = mocap.get_pose()
            if pose is None:
                if iteration == 1 or iteration % int(args.rate) == 0:
                    print("Waiting for first MoCap pose...")
                if not args.dry_run:
                    try:
                        client.send_command(0.0, 0.0)
                    except Exception:
                        pass
                time.sleep(period)
                continue

            x, y, yaw, age = pose
            if age > args.pose_timeout:
                print(f"MoCap pose stale ({age:.2f}s) — stopping")
                if not args.dry_run:
                    client.send_command(0.0, 0.0)
                time.sleep(period)
                continue

            idx, dist = route.closest_index(x, y)
            if dist > args.max_deviation:
                stop_reason = (
                    f"off-route: dist {dist:.2f}m > max {args.max_deviation:.2f}m at idx {idx}"
                )
                break
            if route.reached_end(idx):
                stop_reason = f"reached end of route at idx {idx}/{len(route)}"
                break

            wps_world = route.lookahead(idx)
            wp_body = world_waypoints_to_body_frame(x, y, yaw, wps_world)
            features = np.asarray([x, y, yaw, *wp_body], dtype=np.float32)
            if features.shape[0] != model.expected_input_dim:
                raise RuntimeError(
                    f"Built {features.shape[0]} features but model expects {model.expected_input_dim}"
                )

            raw_command = model.predict(features)
            linear_raw = float(raw_command[0])
            angular_raw = float(raw_command[1])
            linear = clamp(linear_raw * args.speed_scale, -args.max_linear, args.max_linear)
            angular = clamp(angular_raw * args.steering_gain, -args.max_angular, args.max_angular)

            if not args.dry_run:
                client.send_command(linear, angular)

            if iteration % max(1, int(args.rate / 4)) == 0:
                progress = (idx / max(1, len(route) - 1)) * 100.0
                print(
                    f"t={time.time() - t_start:5.1f}s  "
                    f"pose=({x:+.2f}, {y:+.2f}, {math.degrees(yaw):+.1f}°)  "
                    f"idx={idx:4d}/{len(route)} dist={dist:.2f}m  "
                    f"model=({linear_raw:+.3f}, {angular_raw:+.3f})  "
                    f"cmd=({linear:+.3f}, {angular:+.3f})  "
                    f"[{progress:4.1f}%]"
                )

            elapsed = time.time() - t_loop
            if elapsed < period:
                time.sleep(period - elapsed)

    except KeyboardInterrupt:
        stop_reason = "Ctrl+C"
    finally:
        if stop_reason:
            print(f"Stopping: {stop_reason}")
        elif stop_requested.is_set():
            print("Stopping: ESC pressed")
        try:
            if not args.dry_run:
                client.send_command(0.0, 0.0)
        except Exception:
            pass
        client.close()
        mocap.stop()
        listener.stop()
        print("Robot stopped.")


if __name__ == "__main__":
    main()
