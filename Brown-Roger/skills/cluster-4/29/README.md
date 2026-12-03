#  Teleoperate Agile-X Car and Collect Data

Author: Team

Date: 2026-04-27

### Summary

This skill involved writing a python script that worked in the same manner as the hardcoded motion example script from the previous skill, once again directly targeting the IP of the RASTIC limo on the ec444 network. We used the pynput library to track when a user presses keyboard keys, and set the ESC key to quit the program, since Cltr+C conflicted with the keyboard input. We used W to move the limo forward, S to move it backward, and A and D to rotate the wheels left and right. We implemented a 'current_keys' set to track the currently pressed keys, so that if the user presses the 'rotate wheels right' and 'move forward' keys at the same time, both of the 'linear' and 'angular' variables recieve the input and the robot moves forward while keeping its wheels turned right. 

### Evidence of Completion

[https://youtu.be/0pKCU4WlCl0]

### AI and Open Source Code Assertions

- I have documented in my code readme.md and in my code any
software that we have adopted from elsewhere
- I used AI for coding and this is documented in my code as
indicated by comments "AI generated" 



