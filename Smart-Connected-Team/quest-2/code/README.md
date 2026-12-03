# Code Readme

This folder holds the firmware and server code for the live sensor localization quest. **`main/`** contains the ESP-IDF firmware that runs on the ESP3 it talks to the LiDAR (LIDAR-Lite v4) and accelerometer (ADXL343) over a shared I2C bus (GPIOs 22/23), then prints tagged log lines over USB serial. **`node/`** contains the Node.js server (`app.js`) that opens the serial port, parses those lines, and serves the web dashboard (`index.html`) with real-time tables. Build output from ESP-IDF lives under **`build/`**.

## Reminders
- Describe here any software you have adopted from elsewhere by citation or URL
- Your code should include a header with your team member names and date


