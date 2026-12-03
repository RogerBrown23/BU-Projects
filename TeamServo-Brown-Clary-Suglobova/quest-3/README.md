# Motion to Meaning

Authors: Roger Brown, Jackson Clary, Ksenia Suglobova
Date: 2026-04-12

### Summary

This quest required us to combine I2C sensor interfacing with wifi connectivity and Machine Learning applications. We used an ESP32 to read data from an accelerometer unit via I2C and stream that data over a UDP connection to a socket running in nodejs application. That application recorded that data in a CSV format along with the appropriate data label as well as displayed the data live via an html server. The recorded data was used to train an ML model that was then used to classify new incoming data and display its prediction on the same html server. 

### Solution Design
#### Accelerometer Readings and Web Dashboard
We used the accelerometer code from the Quest 2 to read the X, Y, and Z acceleration values and send them to the ESP32 over I2C. These values were then sent over Wifi UDP to Node, using the configuration from Skill 23 (Transferring Data Using UDP), using the ESP32 as a client that pushed the data to the IP of the Raspberry Pi on the same network. It used sendto() to push the data string of acceleration values continuously. Since the ESP32 doesn’t wait for a response, unlike TCP, this allows for faster data transfer. Node is then used to host a local server, to which it passes the accelerometer data using SocketIO. The browser then displays real-time graphs of the accelerations using CanvasJS and HTML. For ease of data collection for training, our dashboard also features start and stop recording buttons as well as a label that assigns a mode (stationary, walking, or running), which initiates the recording of the data to a CSV file with the corresponding label.

#### Machine Learning
This data was then used to train our model by running the training script, which takes 20 data points from the CSV at a time, computes their mean and standard deviation, and adjusts the values accordingly so that the data can be interpreted based on how far off from the “average” value it is, which makes training faster and more reliable. It also divides the data into training (for learning), validation (to monitor for overfitting), and testing (measuring accuracy) buckets. To improve the accuracy of our model, we collected stationary, walking, and running data from all members of our group. After initial training, our web dashboard displays a real-time prediction for the data being fed into it after every 20 samples.

#### Physical Setup
For our IMU wearable, we created an enclosure from athletic fabric that holds the battery, ESP32, and accelerometer. This was tied around the right ankle to ensure the same orientation every time and to keep the IMU stable while the subject is moving.

#### File Structure
```
├── main/                          # ESP32 firmware
│   ├── ADXL343.h                  # Accelerometer register definitions
│   ├── CMakeLists.txt             # Build config for main component
│   ├── idf_component.yml          # Component dependencies
│   ├── Kconfig.projbuild          # WiFi credential settings
│   └── main.c                     # Reads accelerometer over I2C, sends data via UDP
│
├── node/                          # Node.js server and ML pipeline
│   ├── ml/                        # Machine learning module
│   │   ├── artifacts/             # Generated files after training
│   │   │   ├── metadata.json      # Labels, normalization stats, window settings
│   │   │   ├── metrics.json       # Accuracy, loss, confusion matrix from test run
│   │   │   └── model-artifacts.json  # Trained model weights and structure
│   │   ├── compare-runs.js        # Compares accuracy between two training runs
│   │   ├── config.js              # Labels, defaults, data schema
│   │   ├── live-classifier.js     # Runs predictions on live data as it streams in
│   │   ├── model-io.js            # Saves and loads model weights
│   │   ├── preprocess.js          # Windowing, normalization, train/val/test split
│   │   └── train-activity.js      # Reads CSV, trains model, saves output
│   ├── node_modules/              # npm dependencies
│   ├── dataset.csv                # Labeled accelerometer data for training
│   ├── index.html                 # Web dashboard with live charts and recording controls
│   ├── package.json               # Node project config and dependencies
│   ├── package-lock.json          # Locked dependency versions
│   └── README.md                  # Node and ML usage instructions
│
├── CMakeLists.txt                 # Top-level build file
├── dependencies.lock              # ESP-IDF dependency lockfile
├── sdkconfig                      # ESP-IDF project configuration
├── sdkconfig.txt                  # Human-readable config notes
└── README.md                      # Project overview
```
#### Dataflow
<p align="center">
<img src="./images/dataflow.png" width="50%">
</p>

### Quest Summary
Our final confusion matrix was:

                predicted:
              stat  walk  run
actual: stat [ 10,   0,   0 ]  <- perfect
        walk [  2,   6,   1 ]  <- some confusion
        run  [  0,   0,  12 ]  <- perfect

This indicates 100% accuracy on the training data for stationary and walking modes, but only 66% accuracy for walking. This is likely due to the fact that our walking pace was too slow and also too similar to our running pace, so there was not a high level of differentiation in the dataset. This could have also been improved by collecting more data for walking, however, since we collected over 2000 datapoints, for Roger's sanity, we decided to call it a day. 

Failure Case Analysis:
In order to get to this point, we first tried training the model on a dataset only 400 lines long, which resulted in a confusion matrix of:

                predicted:
              stat  walk  run
actual: stat [  9,   1,   0 ]
        walk [  2,   6,   4 ]
        run  [  0,   3,  4  ] 

Representative Sample Window:
0.63,-9.45,-4.24,stationary
-0.08,-9.38,-5.02,stationary
-0.59,-9.69,-1.88,stationary
-0.27,-9.81,-2.39,stationary
-0.27,-10.04,-2,stationary
-0.82,-10.08,-1.33,stationary
-0.86,-10.08,-1.26,stationary
-1.14,-9.92,-2.39,walking
-1.02,-9.89,-2.43,walking
-0.55,-14.16,-1.18,walking
-7.49,-12,0.08,walking
-9.73,-15.77,-5.92,walking
-2.59,-11.38,-0.94,walking
-1.26,-9.92,-3.57,walking
-0.2,-16.51,-4.39,walking
-2.75,-8.87,-2.35,walking
1.61,-15.46,-2.08,walking

This, along with having a confidence level of near 50% while making predictions, did not make for a very good model. Therefore, we analyzed our data and noticed that when switching between modes, we sometimes mixed running data with walking data, walking data with stationary data, and vice versa. To fix this, we implemented a simple button interface in our browser so that we could stop and start the recording at any time, and preemtively select the label for the data. Furthermore, we collected many more samples from our accelerometer (positioned at the ankle) by recording for longer periods of time and sending the data to the CSV more frequently than before. We also chose to halve our training window from 20 to 40, and increase the epochs, so that the model would have more instances to train from and train on them longer. The final confusion matrix was the result of these efforts. 

### Supporting Artifacts
[https://youtu.be/wsBbNOVAWO4] Technical Presentation
[https://youtu.be/KlK6fsQX2iI] Demo

### Self-Assessment 

| Objective Criterion | Rating | Max Value  | 
|---------------------------------------------|:-----------:|:---------:|
| Reliable WiFi streaming of IMU data using UDP | 1 |  1     | 
| Real-time visualization of sensor data | 1 |  1     | 
| Dataset collection and labeling with multiple activities | 1 |  1     | 
| Training and evaluation of machine learning classifier | 1 |  1     | 
| Live activity classification on streaming data | 1 |  1     | 
| System accessible from external network |  |  1     | 
| Clear analysis of at least one failure case |  |  1     |
| Invesigative question and using RASTIC MoCap| | 1 |
|Bonus: Multi-user activity tracking or improved classification robustness| | 1 |

### AI and Open Source Code Assertions

- We have documented in our code readme.md and in our code any software that we have adopted from elsewhere
- We used AI for coding and this is documented in our code as indicated by comments "AI generated" 


