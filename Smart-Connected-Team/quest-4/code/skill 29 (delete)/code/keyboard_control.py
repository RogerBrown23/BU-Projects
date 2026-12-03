#!/usr/bin/env python3

import argparse
import socket
import time
from pynput import keyboard

DEFAULT_IP = "172.16.2.92"
DEFAULT_PORT = 12345
MAX_LINEAR_VEL = 0.3
MAX_ANGULAR_VEL = 1.0

current_keys = set()

def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


class LimoClient:
    def __init__(self, host: str, port: int):
        self.host = host
        self.port = port
        self.sock = None

    def connect(self) -> None:
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.sock.connect((self.host, self.port))
        print(f"Connected to LIMO at {self.host}:{self.port}")

    def send_command(self, linear_vel: float, angular_vel: float) -> None:
        if self.sock is None:
            raise RuntimeError("Socket is not connected")
        linear_vel = clamp(linear_vel, -MAX_LINEAR_VEL, MAX_LINEAR_VEL)
        angular_vel = clamp(angular_vel, -MAX_ANGULAR_VEL, MAX_ANGULAR_VEL)
        message = f"{linear_vel:.4f},{angular_vel:.4f}\n"
        self.sock.sendall(message.encode())

    def close(self) -> None:
        if self.sock is not None:
            self.sock.close()
            self.sock = None


def main() -> None:
    global current_keys

    parser = argparse.ArgumentParser(description="Minimal TCP teleop example for LIMO")
    parser.add_argument("--ip", default=DEFAULT_IP, help="LIMO IP address")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="TCP command port")
    args = parser.parse_args()

    client = LimoClient(args.ip, args.port)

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
            return False

    try:
        client.connect()

        listener = keyboard.Listener(on_press=on_press, on_release=on_release)
        listener.start()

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
            time.sleep(0.05)

    except KeyboardInterrupt:
        print("\nInterrupted, stopping robot...")
    finally:
        try:
            client.send_command(0.0, 0.0)
        except Exception:
            pass
        client.close()


if __name__ == "__main__":
    main()