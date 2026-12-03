# BU-Projects
This is a directory of select projects I completed as a part of my Electrical Engineering coursework at Boston University. Some repositories are owned by my collaborators.

## [TakeOne Tripod](https://github.com/RogerBrown23/BU-Projects/tree/main/Tripod-Project)
A motorized tripod with 4 movement modes (pan, tilt, pedestal, dolly) controllable from an Android app over wifi. The tripod utilizes multiple servo, stepper, and DC motors in order to follow movement commands from the user through an app, and transmits a live picture from the mounted camera to the app. My roles on this project included Head of Electrical Design, Pan and Tilt subteam, Legs and Wheels subteam, and the sole member of the Motor Control Code subteam. In these roles I calculated electrical loads and implemented safety margins, 3D-modeled parts for 3D printing, wrote motor control code and developed a code-scheme to interface with the user-facing app, and performed system integration testing. The link above will lead to a sample of my motor control code and a cut sheet with more product details. The videos below show demonstrations of the final form of the project.  

[Video from camera mounted on the tripod](https://drive.google.com/file/d/1NOrsDWKLUQw6XM1ySrED1eDozZaHiwO0/view?usp=drive_link)
[Video of tripod moving with app control](https://drive.google.com/file/d/11-OY5_U7uybg1_Ad7k7f65jX7wFF-j62/view?usp=drive_link)

## [FPGA I/O ALU Project](https://github.com/RogerBrown23/project_2.srcs)
A Verilog program implementing an Arithmetic Logic Unit on a Nexys A7 FPGA, allowing for input from a USB keyboard and output to a 4-digit 7-segment display. All code was written by me. 

## [FPGA Verilog Dino Game](https://github.com/lukehmcc/EC311-Final)
A Verilog program that runs a clone of the google dinosaur game on a Nexys A7 FPGA. The program takes USB keyboard input and outputs video via VGA. My contributions were mainly in managing keyboard input and game logic, including collisions, controls, and score keeping. 

## [Linux Kernel Module for BeagleBone GPIO](https://github.com/lukehmcc/EC535-final)
A game running on a BeagleBone Black microcontroller controlled by a suite of ultrasonic sensors. My contribution was to create the kernel module that set up the GPIO interface with the ultrasonic sonar and allowed the data from the sensors to be interpreted by the game for player control. This code can be found in km/sonarkm.c in the linked repository. 

## [Eventually - Event Finding Android App](https://github.com/BU-EC327-Spring2025/eventually)
An Android app that helps you find events in your area using Eventbrite's API. My main contribution to the project was UI and UX, including creating the user interface and managing API calls and responses. 

## [Wifi Enabled Motion Predictor](https://github.com/RogerBrown23/BU-Projects/tree/main/TeamServo-Brown-Clary-Suglobova/quest-3)
This project used an accelerometer connected to an ESP32 microcontroller to transmit motion data to a Raspberry Pi microcontroller running a ML algorithm to predict the activity of the user. My main contribution to this project was the program running on the ESP32 to collect, manage, and transmit the data from the accelerometer. This code can be found in code/main/main.c in the linked directory. 




