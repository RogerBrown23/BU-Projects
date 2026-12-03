idf_component_register(SRCS "main.c"
                       INCLUDE_DIRS "."
                       REQUIRES esp_adc esp_timer
                       PRIV_REQUIRES driver)
