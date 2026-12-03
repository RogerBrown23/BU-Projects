/* Blink Example

   This example code is in the Public Domain (or CC0 licensed, at your option.)

   Unless required by applicable law or agreed to in writing, this
   software is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR
   CONDITIONS OF ANY KIND, either express or implied.
*/
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_log.h"
#include "led_strip.h"
#include "sdkconfig.h"

static const char *TAG = "example";
int direction = 1;


/* Use project configuration menu (idf.py menuconfig) to choose the GPIO to blink,
   or you can edit the following line and set a number here.
*/
#define BLINK_GPIO CONFIG_BLINK_GPIO
#define LED_1 21
#define LED_2 17
#define LED_3 16
#define LED_4 19
#define BUTTON 12

static void configure_led(void)
{
    ESP_LOGI(TAG, "Example configured to blink GPIO LED!");
    gpio_reset_pin(LED_1);
    gpio_reset_pin(LED_2);
    gpio_reset_pin(LED_3);
    gpio_reset_pin(LED_4);

    /* Set the GPIO as a push/pull output */
    gpio_set_direction(LED_1, GPIO_MODE_OUTPUT);
    gpio_set_direction(LED_2, GPIO_MODE_OUTPUT);
    gpio_set_direction(LED_3, GPIO_MODE_OUTPUT);
    gpio_set_direction(LED_4, GPIO_MODE_OUTPUT);
}

static void led_sequence(){
    int count = 0;
    while (1) {
        count+=direction;
        count = count < 0 ? 15 : count %16;
        gpio_set_level(LED_1,count & 1);
        gpio_set_level(LED_2,count>>1 & 1);
        gpio_set_level(LED_3,count>>2 & 1);
        gpio_set_level(LED_4,count>>3 & 1);
        printf("\ncount: %d\nLED %d %d!\nLED %d %d!\nLED %d %d!\nLED %d %d!\n",count, LED_1, count & 1,
            LED_2, count>>1 & 1,LED_3, count>>2 & 1,LED_4, count>>3 & 1);

        
        vTaskDelay(CONFIG_BLINK_PERIOD / portTICK_PERIOD_MS);
    };
};

static void IRAM_ATTR button_isr_handler(void* arg){
  direction *= -1;
}

static void button_init(){
  gpio_config_t io_conf = {
    .pin_bit_mask = (1ULL << BUTTON),
    .mode = GPIO_MODE_INPUT,
    .pull_up_en = GPIO_PULLUP_ENABLE,
    .intr_type = GPIO_INTR_POSEDGE
  };
  gpio_config(&io_conf);
  gpio_install_isr_service(0);
  gpio_isr_handler_add(BUTTON, button_isr_handler, NULL);
}

void app_main(void)
{

    /* Configure the peripheral according to the LED type */
    configure_led();
    button_init();
    xTaskCreate(led_sequence,"led_sequence",4096,NULL,5,NULL);
}
