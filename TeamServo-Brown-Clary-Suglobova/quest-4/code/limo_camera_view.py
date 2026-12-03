#!/usr/bin/env python3

"""
View the LIMO camera stream over HTTP.

The camera streamer should already be running on the robot:
    python3 cameraStreamer/limo_stream_camera.py
"""

import argparse

import cv2

DEFAULT_IP = "172.16.2.92"
DEFAULT_PORT = 8000
DEFAULT_PATH = "/video_stream"


def main() -> None:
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

    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                print("Failed to read frame")
                break

            cv2.imshow("LIMO Camera", frame)
            if cv2.waitKey(1) & 0xFF == ord("q"):
                break
    finally:
        cap.release()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
