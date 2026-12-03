#!/usr/bin/env python3

import argparse
import csv
import json
import math
import socket
import sys
import threading
import time
import os
import cv2
import numpy as np
import paho.mqtt.client as mqtt
from pynput import keyboard

DEFAULT_BROKER = "rasticvm.internal"
DEFAULT_LIMO = "777"
DEFAULT_IP = "172.16.1.32"
DEFAULT_PORT = 12345
DEFAULT_MQTT_PORT = 1883
DEFAULT_TOPIC_PREFIX = "rb"

MAX_LINEAR_VEL = 0.5
MAX_ANGULAR_VEL = 1.0
NUM_WAYPOINTS = 3
WAYPOINT_SPACING = 5
OUTPUT_FILE = "limo_data.csv"


def clamp(value, low, high):
    return max(low, min(high, value))


def getFrame():
    parser = argparse.ArgumentParser(description="View the LIMO camera stream")
    parser.add_argument("--ip", default=DEFAULT_IP, help="LIMO IP address")
    parser.add_argument("--port", type=int, default=8000, help="HTTP stream port")
    parser.add_argument("--path", default="/video_stream", help="HTTP stream path")
    args = parser.parse_args()

    url = f"http://{args.ip}:{args.port}{args.path}"
    cap = cv2.VideoCapture(url)

    if not cap.isOpened():
        raise RuntimeError(f"Failed to open camera stream: {url}")

    print(f"Viewing camera stream from {url}")
    print("Press q to quit.")

    ok, frame = cap.read()
    if not ok:
        print("Failed to read frame")
        return None
    return frame


def get_line_x(frame) -> float | None:
    """
    Returns the average x coordinate of all dark blue pixels in a BGR image.
    
    Args:
        image: OpenCV2 image (BGR format, numpy array)
    
    Returns:
        Average x coordinate of dark blue pixels, or None if no such pixels found
    """
    # Convert BGR to HSV for more reliable color detection
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    
    # Dark blue range in HSV
    # Hue: 100–130 (blue region)
    # Saturation: 80–255 (reasonably saturated)
    # Value: 20–100 (dark)
    lower_dark_blue = np.array([100, 80, 20])
    upper_dark_blue = np.array([130, 255, 100])
    
    mask = cv2.inRange(hsv, lower_dark_blue, upper_dark_blue)
    
    # Get x coordinates of all matching pixels
    coords = np.where(mask > 0)  # coords[0]=rows(y), coords[1]=cols(x)
    
    if len(coords[1]) == 0:
        return None
    
    return float(np.mean(coords[1]))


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
    current_keys = set()
    running = True

    def on_press(key):
        try:
            current_keys.add(key.char)
        except AttributeError:
            pass

    def on_release(key):
        try:
            current_keys.discard(key.char)
        except AttributeError:
            pass
        if key == keyboard.Key.esc:
            return False  # Stop the listener

    wp_headers = []
    for i in range(1, NUM_WAYPOINTS + 1):
        wp_headers += [f"wp{i}_x", f"wp{i}_y"]
    fieldnames = ["timestamp", "x", "y", "yaw","line x", "linear_vel", "angular_vel"] + wp_headers

    try:
        client.connect()
        mocap.connect()
        print(f"Recording to {OUTPUT_FILE} — WASD to drive, ESC to stop")

        listener = keyboard.Listener(on_press=on_press, on_release=on_release)
        listener.start()

        with open(OUTPUT_FILE, "a", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            if os.path.getsize(OUTPUT_FILE) == 0:
                writer.writeheader()

            while listener.is_alive():
                linear = 0.0
                angular = 0.0
                if 'w' in current_keys:
                    linear = 0.15
                elif 's' in current_keys:
                    linear = -0.15
                if 'a' in current_keys:
                    angular = 0.5
                elif 'd' in current_keys:
                    angular = -0.5

                client.send_command(linear, angular)

                pose = mocap.get_pose()
                if pose is None:
                    print("No MoCap yet, skipping log...")
                    time.sleep(0.05)
                    continue

                x, y, yaw, age = pose
                pose_buffer.append((x, y))
                line_x = get_line_x(getFrame())

                row = {
                    "timestamp": time.time(),
                    "x": x, "y": y, "yaw": yaw, "line x":line_x,
                    "linear_vel": linear, "angular_vel": angular,
                }
                for i in range(1, NUM_WAYPOINTS + 1):
                    idx = len(pose_buffer) - 1 + i * WAYPOINT_SPACING
                    if idx < len(pose_buffer):
                        row[f"wp{i}_x"] = pose_buffer[idx][0]
                        row[f"wp{i}_y"] = pose_buffer[idx][1]
                    else:
                        row[f"wp{i}_x"] = ""
                        row[f"wp{i}_y"] = ""

                writer.writerow(row)
                f.flush()
                print(f"Logged: x={x:.3f} y={y:.3f} yaw={math.degrees(yaw):.1f} cmd=({linear:.2f},{angular:.2f})")

                time.sleep(0.05)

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