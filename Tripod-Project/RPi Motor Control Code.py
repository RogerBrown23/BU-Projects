import gpiozero
from time import sleep
import math
import threading

gpiozero.Device.pin_factory = gpiozero.pins.pigpio.PiGPIOFactory()

class tripodServo(gpiozero.PWMOutputDevice):
    def __init__(self,pin):
        super().__init__(
            pin,
            active_high = True,
            initial_value = 0.075,
            frequency = 50,
        )
        self.__angle = 0

    def setAngle(self,a):
        if(a < -135):
            self.__angle = -135
        elif(a > 135):
            self.__angle = 135
        else:
            self.__angle = a
        self.value = (self.__angle/2700) + 0.075
    
    def moveTo(self,angle,speed):
        diff = angle - self.__angle
        sign = (diff > 0 ) - (diff < 0)
        for i in range(abs(diff)):
            self.set_angle(self.__angle+sign)
            sleep(speed)

        

class Torso():
    def __init__(self):
        self.motor = gpiozero.Motor(9,11)
        self.button_top = gpiozero.Button(5, pull_up = None, active_state = True)
        self.button_top.when_pressed = self.motor.stop
        self.button_bottom = gpiozero.Button(6, pull_up = None, active_state = True)
        self.button_bottom.when_pressed = self.motor.stop
        self.encoder = gpiozero.DigitalInputDevice(7)

    def up(self,speed):
        if (not self.button_top.is_pressed):
            self.motor.forward(speed)
    
    def down(self,speed):
        if (not self.button_bottom.is_pressed):
            self.motor.backward(speed)

    def stop(self):
        self.motor.stop()


class Stepper():
    def __init__(self):
        self.__step = gpiozero.PWMOutputDevice(14,active_high = True,initial_value = 0,frequency = 1000)
        self.__direction = gpiozero.DigitalOutputDevice(15,active_high = True,initial_value = True)
        self.__angle = 0
        self.__angle_per_step = 0.1125

    def takeSteps(self,number:int ,speed:float ,dir: bool):
        self.__step.frequency = speed*1000
        self.__step.value = 0.5
        self.__direction.value = dir
        sleep(number/self.__step.frequency)
        if(not dir): 
            dir = -1
        self.__angle += number*self.__angle_per_step*dir
        self.__angle = self.__angle%360
        self.__step.value = 0

    def moveTo(self,angle:float ,speed:float ,dir):
        diff = (angle - self.__angle)
        if (((360 - diff)%360 < diff) and not dir):
            diff = 360 - diff
        steps = diff/self.__angle_per_step
        self.takeSteps(steps,speed,dir)

    def ramp(self,start,end,steps):
        for i in range(steps):
            self.__step.value(1)
            sleep(i*(end-start)/steps)
            self.__angle += self.__angle_per_step
            self.__step.value(0)
            sleep(i*(end-start)/steps)

    def moveTo_Ramp(self,angle: float, speed: float, dir):
        diff = angle - self.__angle
        if (((360 - diff)%360 < diff) and not dir):
            diff = 360 - diff
        steps = diff/self.__angle_per_step
        self.ramp(0,speed,0.05*steps)
        self.takeSteps(0.9*steps,speed,dir)
        self.ramp(speed,0,0.05*steps)




tilt = tripodServo(12)
pan = Stepper()
steer = tripodServo(13)
left_wheel = gpiozero.Motor(17,27)
right_wheel = gpiozero.Motor(25,8)
front_wheel = gpiozero.Motor(23,24)
torso = Torso()


#testing functions
def move_up(spd:float ,sec:float):
    torso.up(spd)
    sleep(sec)

def move_down(spd:float ,sec:float):
    torso.down(spd)
    sleep(sec)

def move_forward(spd:float ,sec:float):
    left_wheel.forward(spd)
    right_wheel.forward(spd)
    front_wheel.forward(spd)
    sleep(sec)
    left_wheel.stop()
    right_wheel.stop()
    front_wheel.stop()

def move_backward(spd: float,sec: float):
    left_wheel.backward(spd)
    right_wheel.backward(spd)
    front_wheel.backward(spd)
    sleep(sec)
    left_wheel.stop()
    right_wheel.stop()
    front_wheel.stop()

def kill():
    pan.__step.value = 0
    tilt.value = 0 
    left_wheel.stop()
    right_wheel.stop()
    front_wheel.stop()
    torso.motor.stop()

def json_command(com):
    threads = []
    tilting = threading.Thread(tilt.moveTo, args = (com.tilt.angle, com.tilt.speed))
    panning = threading.Thread(pan.moveToRamp, args = (comm.pan.angle, com.pan.speed, com.pan.dir))
    threads.append(tilting)    
    threads.append(panning)
    steer.setAngle(com.wheels.angle)