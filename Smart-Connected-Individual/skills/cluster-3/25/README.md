 #  Rastic Mocap

Author: Roger Brown

Date: 2026-04-13

### Summary

This skill is about collecting acceleration data and position data for a single object. We used RASTICs motion capture system to record the position of an accelerometer attached to an ESP32 that was streaming the data to a nodejs UDP socket that timestamped the data. Since both datasets were captured separately, I wrote a matlab script to convert their timestamps to a POSIX timestamp and compare them to each other so that the datapoints with the closest timestamps would be concatenated together. 

### Evidence of Completion


<p align="center">
<img src="./images/Rastic_mocap.jpg" width="50%">
</p>



### AI and Open Source Code Assertions

- UDP code taken from Quest code
- AI assistance was used for Matlab data merging code. 



