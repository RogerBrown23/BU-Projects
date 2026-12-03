#Tensorflow hyperparameters
Author: Roger Brown

Date: 2026-04-21

### Summary

In this skill i edited the hyperparameters of the abalone model in order to observe its effects on its data. 
In each test I made a single change from the provided model. Those changes were:
1) adding a third layer with the same width and activation function
2) changing the activiation function from sigmoid to relu
3) changing the width of the layers from 50 to 100

In each case, the validation loss was greater than the validation loss of the default model. For cases 1 and 3 this is likely because the increase in the number of nodes in the model overfit it to the training data. For case 2 it is likely that the sigmoid activation function better fits the training data than a relu, or other changes would need to be made to the model to better suit the relu activation function. 

### Evidence of Completion
- Train.js output is saved in the code folder

### AI and Open Source Code Assertions




