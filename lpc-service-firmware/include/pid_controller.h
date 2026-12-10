#ifndef PID_CONTROLLER_H
#define PID_CONTROLLER_H

#include <stdint.h>
#include <stdbool.h>

typedef struct {
    float ui_last;
    float e_last;
    float last_err;
    float last_up;
    float last_ui;
    float last_out_norm; /* 0.0f .. 1.0f */
    float last_out_pct;  /* 0.0f .. 100.0f */
    bool  initialized;
} PID_Controller_t;

typedef struct {
    uint8_t tick_cnt; /* 0..99 (100 ticks x 100ms = 10.0s window) */
    bool    out_on;
} SSR_PwmGen_t;

/** Reset Tustin discrete PI controller state and cached outputs. */
void PID_Reset(PID_Controller_t *pid);

/**
 * Compute Tustin (trapezoidal) discrete PI output normalized to [0.0, 1.0]
 * and scaled to [0.0, 100.0]% with conditional anti-windup.
 */
float PID_Compute(PID_Controller_t *pid, float setpoint, float measurement,
                  float ts_sec, float kc, float ti, float td);

/** Reset slow time-proportional SSR PWM generator state. */
void SSR_PwmReset(SSR_PwmGen_t *gen);

/** Advance 100-tick (10.0 s at 100 ms/tick) SSR PWM window and return gate state. */
bool SSR_PwmTick(SSR_PwmGen_t *gen, uint8_t duty_percent);

#endif /* PID_CONTROLLER_H */
