idf_component_register(SRCS "main.c"
                       INCLUDE_DIRS "."
                       REQUIRES driver esp_driver_uart esp_driver_i2c esp_adc
                       PRIV_REQUIRES esp_event nvs_flash esp_netif)