#  DDNS

Author: Roger Brown
Date: 2026-04-13

### Summary

This skill is about setting up Dynamic Domain Name Service so we can access a server running on a different network without needing to know its exact IP address.

We made a free hostname on No-IP (jacksonclary.ddns.net) and pointed my Tomato 1.28 router at it using the built-in DDNS client. We also set up a static DHCP reservation so the laptop always grabs 192.168.1.115. Then we set up port forwarding so external port 1337 maps to internal port 3000, which is where a Node.js server is running.
.

### Evidence of Completion
<p align="center">
<img src="./images/ddns.png" width="50%">
</p>


### AI and Open Source Code Assertions

- I have documented in my code readme.md and in my code any
software that we have adopted from elsewhere
- I used AI for coding and this is documented in my code as
indicated by comments "AI generated" 



