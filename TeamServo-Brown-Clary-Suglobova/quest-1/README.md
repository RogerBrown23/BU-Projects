# Controllable Four Legged Walker

Authors: Jackson Clary, Roger Brown, Ksenia Suglobova

Date: 2026-02-10

### Summary

In this quest, we were instructed to create a four-legged walking system. At programmed intervals the servo will shake back and forth to make the walker move forward a fixed number of steps and stop. The system should keep track of elapsed time and continuously report the time until the next walking in seconds. A function for setting the time intervals should be included, which we implemented in the console.

### Solution Design

<p align="center">
<img src="./images/state chart.png" width="50%">
</p>
<p align="center">
Template for Including Graphics
</p>

### Quest Summary
Upon initializing, our walker waits for a timer countdown. During the countdown phase, the user is able to input into the console to update the duration of the countdown and set the number of steps. At the end of the countdown (10 seconds by default), the walker will begin walking, defaulting to 3 steps before stopping and starting the timer countdown again. This cycle repeats indefinitely.

### Investigative Question Response
#### What approach can you use to make setting the time interval dynamic (not hard coded)? Elaborate. 

To make the time interval dynamic, we established communication with the ESP32 using the monitor, and made it so that when a number is entered into the monitor, it is sent over UART communication and the time interval is adjusted.

#### What if the servos were attached to two different microcontrollers? How could you make them actuate the walker forward? Elaborate.

If the servos were attached to two different microcontrollers, we could launch a timer on startup on both of the microcontrollers, and then synchronize the servos by moving them at the same time intervals.

### Supporting Artifacts
[https://drive.google.com/file/d/1DGP9l51N8g8BzKh4VucZhWcf9l_9O9KG/view?usp=drive_link
](url)
### Self-Assessment 

| Objective Criterion | Rating | Max Value  | 
|---------------------------------------------|:-----------:|:---------:|
| Objective One | 1 |  1     |
| Objective Two | 1 |  1     |
| Objective Three | 1 |  1     |
| Objective Four | 0.5 |  1     |
| Objective Five | 1 |  1     |
| Objective Six | 1 |  1     |
| Objective Seven | 1 |  1     |



### AI and Open Source Code Assertions

- We have documented in our code readme.md and in our code any software that we have adopted from elsewhere
- We used AI for coding and this is documented in our code as indicated by comments "AI generated" 


