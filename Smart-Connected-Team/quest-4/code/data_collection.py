#!/usr/bin/env python3

import argparse
import csv
import json
import math
import socket
import sys
import termios
import threading
import time
import tty
import os
from collections import deque

import paho.mqtt.client as mqtt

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
OUTPUT_FILE = "limo_data.csv"


def clamp(value, low, high):
    return max(low, min(high, value))


def get_key():
    fd = sys.stdin.fileno()
    old = termios.tcgetattr(fd)
    try:
        tty.setraw(fd)
        return sys.stdin.read(1)
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, old)


class LimoClient:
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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--broker", default=DEFAULT_BROKER)
    parser.add_argument("--limo", default=DEFAULT_LIMO)
    parser.add_argument("--ip", default=DEFAULT_IP)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--mqtt-port", type=int, default=DEFAULT_MQTT_PORT)
    parser.add_argument("--origin-x", type=float, default=0.0)
    parser.add_argument("--origin-y", type=float, default=0.0)
    args = parser.parse_args()

    client = LimoClient(args.ip, args.port)
    mocap = MQTTPoseSubscriber(
        args.broker, args.mqtt_port, DEFAULT_TOPIC_PREFIX,
        args.limo, args.origin_x, args.origin_y
    )

    pose_buffer = []

    wp_headers = []
    for i in range(1, NUM_WAYPOINTS + 1):
        wp_headers += [f"wp{i}_x", f"wp{i}_y"]
    fieldnames = ["timestamp", "x", "y", "yaw", "linear_vel", "angular_vel"] + wp_headers

    try:
        client.connect()
        mocap.connect()
        print(f"Recording to {OUTPUT_FILE} — WASD to drive, ESC to stop")

        with open(OUTPUT_FILE, "a", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            if os.path.getsize(OUTPUT_FILE) == 0:
                writer.writeheader()
            pending_rows = deque()
            logged_rows = 0

            while True:
                key = get_key()
                if key == '\x1b':
                    break

                linear = angular = 0.0
                if key == 'w':
                    linear = 0.15
                elif key == 's':
                    linear = -0.15
                elif key == 'a':
                    angular = 0.5
                elif key == 'd':
                    angular = -0.5

                client.send_command(linear, angular)

                pose = mocap.get_pose()
                if pose is None:
                    print("No MoCap yet, skipping log...")
                    continue

                x, y, yaw, age = pose
                pose_buffer.append((x, y))
                base_index = len(pose_buffer) - 1

                row = {
                    "timestamp": time.time(),
                    "x": x, "y": y, "yaw": yaw,
                    "linear_vel": linear, "angular_vel": angular,
                }
                pending_rows.append((base_index, row))

                while pending_rows and (
                    pending_rows[0][0] + NUM_WAYPOINTS * WAYPOINT_SPACING < len(pose_buffer)
                ):
                    sample_index, ready_row = pending_rows.popleft()
                    for i in range(1, NUM_WAYPOINTS + 1):
                        idx = sample_index + i * WAYPOINT_SPACING
                        ready_row[f"wp{i}_x"] = pose_buffer[idx][0]
                        ready_row[f"wp{i}_y"] = pose_buffer[idx][1]
                    writer.writerow(ready_row)
                    logged_rows += 1

                f.flush()
                print(
                    f"Queued sample: x={x:.3f} y={y:.3f} yaw={math.degrees(yaw):.1f} "
                    f"cmd=({linear:.2f},{angular:.2f}) logged={logged_rows} pending={len(pending_rows)}"
                )

    except KeyboardInterrupt:
        print("\nInterrupted, stopping robot...")
    finally:
        try:
            client.send_command(0.0, 0.0)
        except Exception:
            pass
        client.close()
        mocap.stop()
        print(f"Data saved to {OUTPUT_FILE}")


if __name__ == "__main__":
    main()