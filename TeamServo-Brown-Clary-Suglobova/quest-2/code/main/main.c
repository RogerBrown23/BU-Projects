#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include "sdkconfig.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <stdbool.h>
#include "driver/i2c.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "./ADXL343.h"

static const char *LIDAR_TAG  = "lidar";
static const char *ACCEL_TAG  = "accelerometer";

//LIDAR + ACCELEROMETER I2C
#define I2C_EXAMPLE_MASTER_SCL_IO          22
#define I2C_EXAMPLE_MASTER_SDA_IO          23
#define I2C_EXAMPLE_MASTER_NUM             I2C_NUM_0
#define I2C_EXAMPLE_MASTER_TX_BUF_DISABLE  0
#define I2C_EXAMPLE_MASTER_RX_BUF_DISABLE  0
#define I2C_EXAMPLE_MASTER_FREQ_HZ         400000   // 400kHz (LIDAR-Lite v4 max; ADXL343 compatible)
#define WRITE_BIT                          I2C_MASTER_WRITE
#define READ_BIT                           I2C_MASTER_READ
#define ACK_CHECK_EN                       true
#define ACK_CHECK_DIS                      false
#define ACK_VAL                            I2C_MASTER_ACK
#define NACK_VAL                           I2C_MASTER_NACK

//LIDAR
#define LIDAR_ADDR      0x62
#define REG_ACQ_CMD     0x00
#define REG_STATUS      0x01
#define REG_DIST_LOW    0x10

//ACCELEROMETER
#define ACCEL_ADDR   ADXL343_ADDRESS 

// Displacement / fusion
#define ACCEL_THRESHOLD     0.095f   // m/s² ZUPT clamp
#define COMP_ALPHA          0.95f    // complementary filter weight
#define CALIBRATION_SAMPLES 20

static float biasX = 0.0f;
static float calibBuf[CALIBRATION_SAMPLES];
static int   calibCount = 0;
static bool  calibrated = false;
static float velX = 0.0f, velY = 0.0f, velZ = 0.0f;
static float dispX = 0.0f, dispY = 0.0f, dispZ = 0.0f;
static float fusionDisp = 0.0f;
static int64_t lastAccelUs = 0;

static uint16_t lidarBaseline = 0;
static bool     lidarBaselineSet = false;
static float    lastLidarDisp = 0.0f;

// accelerometer filtering
#define NUM_OF_SAMPLES  10
#define THRESHOLD 0.02 

// timing
#define TIME_STEP_MS    500

// i2c init for accelerometer + lidar
static void i2c_master_init(void) {
    printf("\n>> i2c Config\n");
    int err;

    int i2c_master_port = I2C_EXAMPLE_MASTER_NUM;

    i2c_config_t conf;
    conf.mode             = I2C_MODE_MASTER;
    conf.sda_io_num       = I2C_EXAMPLE_MASTER_SDA_IO;
    conf.sda_pullup_en    = GPIO_PULLUP_ENABLE;
    conf.scl_io_num       = I2C_EXAMPLE_MASTER_SCL_IO;
    conf.scl_pullup_en    = GPIO_PULLUP_ENABLE;
    conf.master.clk_speed = I2C_EXAMPLE_MASTER_FREQ_HZ;
    conf.clk_flags        = 0;

    err = i2c_param_config(i2c_master_port, &conf);
    if (err == ESP_OK) { printf("- parameters: ok\n"); }

    err = i2c_driver_install(i2c_master_port, conf.mode,
                             I2C_EXAMPLE_MASTER_RX_BUF_DISABLE,
                             I2C_EXAMPLE_MASTER_TX_BUF_DISABLE, 0);
    if (err == ESP_OK) { printf("- initialized: yes\n\n"); }

    i2c_set_data_mode(i2c_master_port, I2C_DATA_MODE_MSB_FIRST, I2C_DATA_MODE_MSB_FIRST);
}


// lidar functions
static esp_err_t lidar_write(uint8_t reg, uint8_t value) {
    i2c_cmd_handle_t cmd = i2c_cmd_link_create();
    i2c_master_start(cmd);
    i2c_master_write_byte(cmd, (LIDAR_ADDR << 1) | WRITE_BIT, ACK_CHECK_EN);
    i2c_master_write_byte(cmd, reg, ACK_CHECK_EN);
    i2c_master_write_byte(cmd, value, ACK_CHECK_EN);
    i2c_master_stop(cmd);
    esp_err_t err = i2c_master_cmd_begin(I2C_EXAMPLE_MASTER_NUM, cmd, 1000 / portTICK_PERIOD_MS);
    i2c_cmd_link_delete(cmd);
    return err;
}

static esp_err_t lidar_read(uint8_t reg, uint8_t *data, size_t len) {
    // Set register address pointer
    i2c_cmd_handle_t cmd = i2c_cmd_link_create();
    i2c_master_start(cmd);
    i2c_master_write_byte(cmd, (LIDAR_ADDR << 1) | WRITE_BIT, ACK_CHECK_EN);
    i2c_master_write_byte(cmd, reg, ACK_CHECK_EN);
    i2c_master_stop(cmd);
    esp_err_t err = i2c_master_cmd_begin(I2C_EXAMPLE_MASTER_NUM, cmd, 1000 / portTICK_PERIOD_MS);
    i2c_cmd_link_delete(cmd);
    if (err != ESP_OK) return err;

    // Read bytes
    cmd = i2c_cmd_link_create();
    i2c_master_start(cmd);
    i2c_master_write_byte(cmd, (LIDAR_ADDR << 1) | READ_BIT, ACK_CHECK_EN);
    if (len > 1)
        i2c_master_read(cmd, data, len - 1, ACK_VAL);
    i2c_master_read_byte(cmd, data + len - 1, NACK_VAL);
    i2c_master_stop(cmd);
    err = i2c_master_cmd_begin(I2C_EXAMPLE_MASTER_NUM, cmd, 1000 / portTICK_PERIOD_MS);
    i2c_cmd_link_delete(cmd);
    return err;
}

static void takeRange(void) {
    lidar_write(REG_ACQ_CMD, 0x04);
}

static void waitForBusy(void) {
    uint8_t status;
    do {
        lidar_read(REG_STATUS, &status, 1);
    } while (status & 0x01);
}

static uint16_t readDistance(void) {
    uint8_t data[2] = {0};
    lidar_read(REG_DIST_LOW, data, 2);
    return (uint16_t)(data[1] << 8 | data[0]);
}

static uint16_t distanceSingle(void) {
    takeRange();
    waitForBusy();
    return readDistance();
}

uint16_t dist;

static void lidar_task(void *pvParameters) {
    while (1) {
        dist = distanceSingle();
        if (dist > 0) {
            if (!lidarBaselineSet) {
                lidarBaseline = dist;
                lidarBaselineSet = true;
            }
            lastLidarDisp = (float)((int)dist - (int)lidarBaseline);
            ESP_LOGI(LIDAR_TAG, "Distance: %d cm  |  Disp: %.0f cm", dist, (double)lastLidarDisp);
        }
        vTaskDelay(1000 / portTICK_PERIOD_MS);
    }
}


// accelerometer functions

int getDeviceID(uint8_t *data) {
    int ret;
    i2c_cmd_handle_t cmd = i2c_cmd_link_create();
    i2c_master_start(cmd);
    i2c_master_write_byte(cmd, (ACCEL_ADDR << 1) | WRITE_BIT, ACK_CHECK_EN);
    i2c_master_write_byte(cmd, ADXL343_REG_DEVID, ACK_CHECK_EN);
    i2c_master_start(cmd);
    i2c_master_write_byte(cmd, (ACCEL_ADDR << 1) | READ_BIT, ACK_CHECK_EN);
    i2c_master_read_byte(cmd, data, ACK_CHECK_DIS);
    i2c_master_stop(cmd);
    ret = i2c_master_cmd_begin(I2C_EXAMPLE_MASTER_NUM, cmd, 1000 / portTICK_PERIOD_MS);
    i2c_cmd_link_delete(cmd);
    return ret;
}

int writeRegister(uint8_t reg, uint8_t data) {
    i2c_cmd_handle_t cmd = i2c_cmd_link_create();
    i2c_master_start(cmd);
    i2c_master_write_byte(cmd, (ACCEL_ADDR << 1) | WRITE_BIT, ACK_CHECK_EN);
    i2c_master_write_byte(cmd, reg, ACK_CHECK_EN);
    i2c_master_write_byte(cmd, data, ACK_CHECK_EN);
    i2c_master_stop(cmd);
    int ret = i2c_master_cmd_begin(I2C_EXAMPLE_MASTER_NUM, cmd, 1000 / portTICK_PERIOD_MS);
    i2c_cmd_link_delete(cmd);
    return ret;
}

uint8_t readRegister(uint8_t reg) {
    uint8_t data;
    i2c_cmd_handle_t cmd = i2c_cmd_link_create();
    i2c_master_start(cmd);
    i2c_master_write_byte(cmd, (ACCEL_ADDR << 1) | WRITE_BIT, ACK_CHECK_EN);
    i2c_master_write_byte(cmd, reg, ACK_CHECK_EN);
    i2c_master_start(cmd);
    i2c_master_write_byte(cmd, (ACCEL_ADDR << 1) | READ_BIT, ACK_CHECK_EN);
    i2c_master_read_byte(cmd, &data, NACK_VAL);
    i2c_master_stop(cmd);
    i2c_master_cmd_begin(I2C_EXAMPLE_MASTER_NUM, cmd, 1000 / portTICK_PERIOD_MS);
    i2c_cmd_link_delete(cmd);
    return data;
}

int16_t read16(uint8_t reg) {
    uint8_t LSB;
    uint8_t MSB;
    int16_t data;
    i2c_cmd_handle_t cmd = i2c_cmd_link_create();
    i2c_master_start(cmd);
    i2c_master_write_byte(cmd, (ACCEL_ADDR << 1) | WRITE_BIT, ACK_CHECK_EN);
    i2c_master_write_byte(cmd, reg, ACK_CHECK_EN);
    i2c_master_start(cmd);
    i2c_master_write_byte(cmd, (ACCEL_ADDR << 1) | READ_BIT, ACK_CHECK_EN);
    i2c_master_read_byte(cmd, &LSB, ACK_VAL);
    i2c_master_read_byte(cmd, &MSB, NACK_VAL);
    i2c_master_stop(cmd);
    i2c_master_cmd_begin(I2C_EXAMPLE_MASTER_NUM, cmd, 1000 / portTICK_PERIOD_MS);
    i2c_cmd_link_delete(cmd);
    data = (int16_t)(MSB << 8 | LSB);
    return data;
}

void setRange(range_t range) {
    uint8_t format = readRegister(ADXL343_REG_DATA_FORMAT);
    format &= ~0x0F;
    format |= range;
    format |= 0x08;   // FULL-RES bit
    writeRegister(ADXL343_REG_DATA_FORMAT, format);
}

range_t getRange(void) {
    return (range_t)(readRegister(ADXL343_REG_DATA_FORMAT) & 0x03);
}

dataRate_t getDataRate(void) {
    return (dataRate_t)(readRegister(ADXL343_REG_BW_RATE) & 0x0F);
}

void getAccel(float *xp, float *yp, float *zp) {
    int16_t x, y, z;
    x = read16(ADXL343_REG_DATAX0);
    y = read16(ADXL343_REG_DATAY0);
    z = read16(ADXL343_REG_DATAZ0);
    *xp = x * ADXL343_MG2G_MULTIPLIER * SENSORS_GRAVITY_STANDARD;
    *yp = y * ADXL343_MG2G_MULTIPLIER * SENSORS_GRAVITY_STANDARD;
    *zp = (z * ADXL343_MG2G_MULTIPLIER * SENSORS_GRAVITY_STANDARD) - 9.81;
}

void calcDisplacement(float ax, float ay, float az) {
    int64_t nowUs = esp_timer_get_time();
    float dt = (lastAccelUs > 0) ? (float)(nowUs - lastAccelUs) / 1e6f : TIME_STEP_MS / 1000.0f;
    lastAccelUs = nowUs;

    if (!calibrated) {
        if (calibCount < CALIBRATION_SAMPLES) {
            calibBuf[calibCount++] = ax;
            return;
        }
        biasX = 0.0f;
        for (int i = 0; i < CALIBRATION_SAMPLES; i++) {
            biasX += calibBuf[i];
        }
        biasX /= (float)CALIBRATION_SAMPLES;
        calibrated = true;
        return;
    }

    float xCorr = ax - biasX;
    if (fabsf(xCorr) < ACCEL_THRESHOLD) {
        velX = 0.0f;
    } else {
        velX += xCorr * dt;
    }
    velY += ay * dt;
    velZ += az * dt;

    float accelStepCm = velX * dt * 100.0f;
    dispX = COMP_ALPHA * (dispX + accelStepCm) + (1.0f - COMP_ALPHA) * lastLidarDisp;
    dispY += velY * dt * 100.0f;
    dispZ += velZ * dt * 100.0f;

    fusionDisp = (dispX + lastLidarDisp) / 2.0f;
}

static void accel_init(void) {
    uint8_t deviceID;
    getDeviceID(&deviceID);
    if (deviceID == 0xE5) {
        printf("\n>> Found ADXL343\n");
    }

    writeRegister(ADXL343_REG_INT_ENABLE, 0);

    setRange(ADXL343_RANGE_2_G);
    printf("- Range:  +/- ");
    switch (getRange()) {
        case ADXL343_RANGE_16_G: printf("16 "); break;
        case ADXL343_RANGE_8_G:  printf("8 ");  break;
        case ADXL343_RANGE_4_G:  printf("4 ");  break;
        case ADXL343_RANGE_2_G:  printf("2 ");  break;
        default:                 printf("?? "); break;
    }
    printf(" g\n");

    printf("- Data Rate:  ");
    switch (getDataRate()) {
        case ADXL343_DATARATE_3200_HZ: printf("3200 ");  break;
        case ADXL343_DATARATE_1600_HZ: printf("1600 ");  break;
        case ADXL343_DATARATE_800_HZ:  printf("800 ");   break;
        case ADXL343_DATARATE_400_HZ:  printf("400 ");   break;
        case ADXL343_DATARATE_200_HZ:  printf("200 ");   break;
        case ADXL343_DATARATE_100_HZ:  printf("100 ");   break;
        case ADXL343_DATARATE_50_HZ:   printf("50 ");    break;
        case ADXL343_DATARATE_25_HZ:   printf("25 ");    break;
        case ADXL343_DATARATE_12_5_HZ: printf("12.5 ");  break;
        case ADXL343_DATARATE_6_25HZ:  printf("6.25 ");  break;
        case ADXL343_DATARATE_3_13_HZ: printf("3.13 ");  break;
        case ADXL343_DATARATE_1_56_HZ: printf("1.56 ");  break;
        case ADXL343_DATARATE_0_78_HZ: printf("0.78 ");  break;
        case ADXL343_DATARATE_0_39_HZ: printf("0.39 ");  break;
        case ADXL343_DATARATE_0_20_HZ: printf("0.20 ");  break;
        case ADXL343_DATARATE_0_10_HZ: printf("0.10 ");  break;
        default:                       printf("???? "); break;
    }
    printf(" Hz\n\n");

    writeRegister(ADXL343_REG_POWER_CTL, 0x08);
}

static void accel_task_avg(void *pvParameters) {
    float xRead, yRead, zRead;
    float xAvg, yAvg, zAvg;
    while (1) {
        xAvg = 0; yAvg = 0; zAvg = 0;
        for (int i = 0; i < NUM_OF_SAMPLES; i++) {
            getAccel(&xRead, &yRead, &zRead);
            xAvg += xRead; yAvg += yRead; zAvg += zRead;
            vTaskDelay((TIME_STEP_MS / NUM_OF_SAMPLES) / portTICK_PERIOD_MS);
        }
        xAvg /= (float)NUM_OF_SAMPLES;
        yAvg /= (float)NUM_OF_SAMPLES;
        zAvg /= (float)NUM_OF_SAMPLES;
        double roll  = atan2((double)yAvg, (double)zAvg) * 57.3;
        double pitch = atan2(-(double)xAvg, sqrt((double)(yAvg*yAvg + zAvg*zAvg))) * 57.3;
        calcDisplacement(xAvg, yAvg, zAvg);
        if (calibrated) {
            ESP_LOGI(ACCEL_TAG, "X: %6.2f  Y: %6.2f  Z: %6.2f m/s^2  |  Roll: %6.2f  Pitch: %6.2f deg  |  DispX: %.2f  DispY: %.2f  DispZ: %.2f  Fusion: %.2f cm",
                     (double)xAvg, (double)yAvg, (double)zAvg, roll, pitch,
                     (double)dispX, (double)dispY, (double)dispZ, (double)fusionDisp);
        }
    }
}

static void accel_task_thresh(void *pvParameters) {
    float xRead, yRead, zRead;
    float xVal = 0, yVal = 0, zVal = 0;
    while (1) {
        getAccel(&xRead, &yRead, &zRead);
        if (fabsf(xRead - xVal) > THRESHOLD) xVal = xRead;
        if (fabsf(yRead - yVal) > THRESHOLD) yVal = yRead;
        if (fabsf(zRead - zVal) > THRESHOLD) zVal = zRead;
        double roll  = atan2((double)yVal, (double)zVal) * 57.3;
        double pitch = atan2(-(double)xVal, sqrt((double)(yVal*yVal + zVal*zVal))) * 57.3;
        calcDisplacement(xVal, yVal, zVal);
        if (calibrated) {
            ESP_LOGI(ACCEL_TAG, "X: %6.2f  Y: %6.2f  Z: %6.2f m/s^2  |  Roll: %6.2f  Pitch: %6.2f deg  |  DispX: %.2f  DispY: %.2f  DispZ: %.2f  Fusion: %.2f cm",
                     (double)xVal, (double)yVal, (double)zVal, roll, pitch,
                     (double)dispX, (double)dispY, (double)dispZ, (double)fusionDisp);
        }
        vTaskDelay(TIME_STEP_MS / portTICK_PERIOD_MS);
    }
}


// main function

void app_main(void) {

    //i2c
    i2c_master_init();
    vTaskDelay(22 / portTICK_PERIOD_MS);   //22ms boot time for lidar

    //accelerometer
    accel_init();

    //tasks
    xTaskCreate(lidar_task, "lidar_task", 4096, NULL, 5, NULL);
    xTaskCreate(accel_task_avg, "accel_task", 4096, NULL, 5, NULL); //switch between accel_task_avg and accel_task_thresh
}
