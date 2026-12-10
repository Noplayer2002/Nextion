#include "pid_controller.h"
#include <math.h>
#include <string.h>

static float clamp_unit(float v) {
    if (v < 0.0f) return 0.0f;
    if (v > 1.0f) return 1.0f;
    return v;
}

void PID_Reset(PID_Controller_t *pid) {
    if (!pid) return;
    memset(pid, 0, sizeof(*pid));
}

float PID_Compute(PID_Controller_t *pid, float setpoint, float measurement,
                  float ts_sec, float kc, float ti, float td) {
    /* Pure Tustin PI (HMS CSHTDKQT p.324); D term is intentionally unused
     * to avoid derivative spikes on noisy PT1000/TMUX readings. */
    (void)td;
    if (!pid || !isfinite(setpoint) || !isfinite(measurement)) {
        return 0.0f;
    }

    float e_t = setpoint - measurement;
    if (!pid->initialized) {
        pid->e_last      = e_t;
        pid->ui_last     = 0.0f;
        pid->initialized = true;
    }

    float up_t = kc * e_t;
    float du_i = (ti > 1e-3f && ts_sec > 0.0f)
                     ? (((kc * ts_sec) / (2.0f * ti)) * (e_t + pid->e_last))
                     : 0.0f;

    /* Conditional anti-windup: freeze integrator when saturated and error pushes further */
    float u_unsat = up_t + pid->ui_last + du_i;
    float ui_t;
    if ((u_unsat > 1.0f && e_t > 0.0f) || (u_unsat < 0.0f && e_t < 0.0f)) {
        ui_t = pid->ui_last;
    } else {
        ui_t = pid->ui_last + du_i;
    }
    ui_t = clamp_unit(ui_t);

    float u_t = clamp_unit(up_t + ui_t);

    pid->ui_last       = ui_t;
    pid->e_last        = e_t;
    pid->last_err      = e_t;
    pid->last_up       = up_t;
    pid->last_ui       = ui_t;
    pid->last_out_norm = u_t;
    pid->last_out_pct  = u_t * 100.0f;

    return pid->last_out_pct;
}

void SSR_PwmReset(SSR_PwmGen_t *gen) {
    if (!gen) return;
    gen->tick_cnt = 0U;
    gen->out_on   = false;
}

bool SSR_PwmTick(SSR_PwmGen_t *gen, uint8_t duty_percent) {
    if (!gen) return false;
    if (duty_percent > 100U) {
        duty_percent = 100U;
    }

    uint8_t cur = gen->tick_cnt;
    gen->tick_cnt = (cur >= 99U) ? 0U : (uint8_t)(cur + 1U);
    gen->out_on   = (duty_percent > 0U) && (cur < duty_percent);
    return gen->out_on;
}
