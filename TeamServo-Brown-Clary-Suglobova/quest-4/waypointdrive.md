# Teaching a Car to Drive

Neural networks can be trained on the demonstrations of human drivers to learn to navigate in environments. Your goal in this quest
is to teach an autonomous vehicle to drive by imitating an driving expert (imitation learning).

In this quest, your goal is to teach an autonomous vehicle to drive by predicting future waypoints from sensor input, and using a PID controller to follow those waypoints. This design separates what to do from how to do it. The neural network predicts where the car should go, and the PID controller ensures the vehicle follows that plan smoothly and safely.

<p align="center">
<img src="/docs/images/construction_16x9_7s_1080p.gif" width="90%" />
</p>
<p align="center">
<i>Car that learns to drive like a human</i>
</p>



## Description 

End-to-end prediction of steering and throttle can be difficult to interpret and unstable. In this quest, you will instead train a model to predict a short sequence of future waypoints from sensor input collected during expert driving.

Your system will consist of two stages:

(a) collecting data from sensors, e.g., LiDAR, IR, camera, while an expert drives through an obstacle course
(b) training a neural network that predicts future waypoints from the sensor input
(c) using a PID controller to convert those waypoints into steering and throttle commands

The final system will be evaluated on an obstacle course, where the vehicle must navigate turns and avoid obstacles using the learned model and controller.


## Assignment
1. Design and build your solution to enable waypoint-based autonomous driving
2. Train a neural network to predict future waypoints from sensor input
3. Implement a PID controller to follow predicted waypoints
4. Demonstrate autonomous driving on the obstacle course

## Problem Decomposition

1. Establish the use of selected sensors on the vehicle, e.g., LiDAR, IR, camera  

2. Define a waypoint representation. For example, predict the next 2 to 5 future positions of the vehicle relative to its current pose  

3. Collect data comprising of: sensor input, vehicle trajectory from expert driving , future waypoints derived from the trajectory  

4. Save the data into a CSV either by saving data from the console into a CSV, or sending the data to Node via UDP and then saving as a CSV  

5. Leverage the CSV to build a dataset where: input = sensor data, output = future waypoints  

6. Train your neural network using TensorFlow.js or another framework to predict waypoints  

7. Implement a PID controller: steering control based on heading or lateral error to waypoint and speed control based on distance or desired velocity  

8. Once the model is trained, send predicted waypoints to the controller via Node and UDP  

9. Apply the PID controller to generate steering and throttle commands on the vehicle  

10. Test the full system on the obstacle course

NOTE: It's critical to always operate vehicle at low speeds/ introduce
safety breaks.

Optional: Design your own neural network to predict control signals
from sensor input. An end-to-end driving network architecture example
is shown in Figure 4: https://arxiv.org/pdf/1604.07316v1.pdf

## Reference Material
- [SelfD](SelfD: Self-Learning Large-Scale Driving Policies From the Web)
## Reference Material

- [AgileX Robotics Documentation](https://global.agilex.ai/)  
  Platform documentation, SDKs, and examples for controlling AgileX vehicles  
- [ROS2 Navigation and Control Tutorials](https://docs.ros.org/en/humble/Tutorials.html)  
  Useful for understanding waypoint following, coordinate frames, and control pipelines
  *Current ROS2 active distributions are Humble, Jazzy and Kilted but the tutorial should be almost identical.
- [Pure Pursuit and Path Tracking (Overview)](https://www.ri.cmu.edu/pub_files/pub4/coulter_r_craig_1992_1/coulter_r_craig_1992_1.pdf)  
  Classic method for converting waypoints into steering commands  
- [PID Control Basics (Practical Guide)](https://ctms.engin.umich.edu/CTMS/index.php?example=Introduction&section=ControlPID)  
  Clear explanation of PID behavior, tuning, and stability  
- [PyTorch Tutorials](https://pytorch.org/tutorials/) or [TensorFlow Tutorials](https://www.tensorflow.org/tutorials)  
  Modern resources for training neural networks for waypoint prediction  
- [NVIDIA End-to-End Driving Paper (for context)](https://arxiv.org/pdf/1604.07316v1.pdf)  
  Background on imitation learning for driving (contrast with waypoint-based approach)  
- [UDP Communication in Node.js](https://nodejs.org/api/dgram.html)  
  Reference for sending and receiving data between vehicle and server  

## Rubric

| Objective Criterion | Rating | Max Value |
|---------------------------------------------|:------:|:---------:|
| Sensor setup and data collection |  | 1 |
| Dataset construction with waypoint labels |  | 1 |
| Waypoint prediction model trained and evaluated |  | 1 |
| Integration of model and control pipeline |  | 1 |
| Able to handle a turn |  | 1 |
| Successful navigation of half the obstacle course |  | 1 |
| Bonus: Car can take user command and turn left, right, forward | | 1 | 
