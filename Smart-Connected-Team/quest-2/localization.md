<img width="1714" height="105" alt="image" src="https://github.com/user-attachments/assets/fd5ccf33-bfa2-4911-808c-3e1d5d339a1a" /># Sensor Fusion Localization

In this quest you will bring up most of the analog sensors in the kit
and display the measured values on a GUI.  The goal is to mimic the
performance of a localization system, while also learning how to set up the
sensors for future projects.

<p align="center">
<img src="/docs/images/loc.jpg" width="50%" />
</p>
<p align="center">
<i> Functionality and Visualization of Localization System. We will implement the green path. Map and point cloud are for illustrative purposes only. </i>
</p>


## Description

By "bring up" this means:
- Read the spec sheets on voltage and power requirements for each sensor and make a list of what you need from the ESP
- note voltage ranges and whether a voltage divider is required
- Sort out which I/O or ADC channels you plan to use for each sensor
- Wire up each sensor on the breadboard (do this iteratively, not all at once for least frustration)
- Write and/or adopt code from ESP distribution to read each sensor and validate the input values
- Convert raw values to engineering units
- Display on your console as text 

Once you have successfully outputted the measured values on the
screen, the next step is to deliver them to a plotting program for
live graphic visualization.

Conveniently, the sensors included all output measurements as an
analog signal. Later you will investigate other digital ways to
interface to sensors. These sensors will be used to support different
quests so it's good to have a modular solution. For each
sensor/modality, plan to collect data and compare results as graphic
output. To make this work you will need to adopt a way to bring the
measured data from the ESP32 to a connected host where you are required to
plot the collected data.

This problem breaks down into different independent parts. We
recommend that you use this breakdown so that you can independently
test and validate each before you integrate:

1. Module to display values on the console as text
2. Module to read the ultrasonic sensor
3. Module to read the LiDAR sensor
4. Module to save console data to a file on your host in text or JSON
5. Module to read data from your host file and plot (we recommend using CanvasJS and node.js on your laptop)
6. Module to convert accelerometer units to distance. 

## Solution Requirements
- For each sensor you integrate, establish the ranges, offsets, and limitations (read the spec sheets)
- Specify the pin assignments (table) for the ESP and each device
- Develop formulae to convert measured units into common engineering units among the sensors
- Plotting: your plotting part should generate real-time display(s)
- Distance analysis: measure the noise/error level in your solution precisely
- Sensor fusion: come up with strategies to improve localization with sensor fusion. 

## Assignment
1. Design and build your solution to meet criteria specified in the rubric
2. Demonstrate your work
3. Reporting as per quest reporting instructions
## 4.  Investigative question: Do you observe any patterns in the noise? How could you improve localization under the noisier scenarios? 

## Rubric

| Objective Criterion | Rating | Max Value  | 
|---------------------------------------------|:-----------:|:---------:|
| Converts raw ADC values into correct engineering units for sonar, lidar   |  |  1     | |
| Generates real-time plot(s) on host machine from live sensor and localization  |  |  1     | |
| Quantifies noise/error using double integration from accelerometer (using ground truth) |  |  1     | |
| Implements a basic sensor fusion strategy (only one additional sensor is sufficient) to improve localization estimate  |  |  1     | |
| Exploring the role of at least 2 filtering mechanisms (e.g., one temporal, one threshold based)  |  |  1     | |
| Compare with a smartphone accelerometer-based positioning (offline, just report the quality with double integrating smartphone accelerometer, can use Sensor Logger on Android or iPhone) |  |  1     | |
| Investigative question |  |  1     | |
|---------------------------------------------|-----|----|
| Bonus: Make positioning orientation invariant  |  |  1     | |

