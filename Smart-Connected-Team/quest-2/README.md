# Quest Name

Authors: Jackson Clary, Ksenia Suglobova, Roger Brown

Date: 2026-05-03

### Summary

This quest implements **live sensor localization** using an ESP32 with a LiDAR (LIDAR-Lite v4) and an accelerometer (ADXL343) on a shared breadboard. The goal is to stream sensor data over USB serial to a Node.js server, compute displacement from both sensors, and visualize everything in a browser dashboard so you can compare LiDAR vs. accelerometer displacement for accuracy testing.

To get it working we: (1) ran the ESP32 firmware (ESP-IDF) that polls LiDAR and accelerometer over I2C and logs tagged lines at 115200 baud; (2) built a Node.js server that opens the serial port, parses those log lines with regexes, double-integrates acceleration into displacement and uses the first LiDAR reading as a baseline to report LiDAR displacement; (3) served a single-page HTML dashboard over HTTP and pushed parsed data in real time via Socket.IO to CanvasJS charts—four rows: per-axis acceleration, accelerometer displacement, LiDAR displacement, and a comparison chart of both displacements.

### Solution Design

Hardware Diagram - Lidar and Accelerometer connected to ESP32 via the same I2C bus on GPIOs 22 and 23. 
<p align="center">
<img src="./images/hardware_diagram.png" width="50%">
</p>
<p align="center">
</p>

Software Diagram
<p align="center">
<img src="./images/software_diagram.png" width="50%">
</p>
<p align="center">
</p>

### Quest Summary

We got real-time LiDAR and accelerometer data streaming to the browser with displacement computed on the server and displayed in four rows of charts. The comparison chart (chart on row 4 of server) lets you see which accelerometer axis best matches LiDAR displacement when you move the breadboard along the LiDAR’s line of sight.


### Supporting Artifacts
- [Link to video demo](https://drive.google.com/file/d/14VEPah0epYOvPNWNdkSJjcCTMS_JOoUp/view?usp=sharing).

### Self-Assessment 

| Objective Criterion | Rating | Max Value  | 
|---------------------------------------------|:-----------:|:---------:|
| Objective One |  |  1     | 
| Objective Two |  |  1     | 
| Objective Three |  |  1     | 
| Objective Four |  |  1     | 
| Objective Five |  |  1     | 
| Objective Six |  |  1     | 
| Objective Seven |  |  1     | 



### AI and Open Source Code Assertions

- We have documented in our code readme.md and in our code any software that we have adopted from elsewhere
- We used AI for coding and this is documented in our code as indicated by comments "AI generated" 


