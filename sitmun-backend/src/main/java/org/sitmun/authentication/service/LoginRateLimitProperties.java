package org.sitmun.authentication.service;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * Limits on failed password logins. Each limit allows its number of failures, then refills one
 * failure every {@code window / limit}.
 */
@Validated
@ConfigurationProperties(prefix = "sitmun.authentication.login-rate-limit")
public record LoginRateLimitProperties(
    @DefaultValue("true") boolean enabled,
    @NotNull @DefaultValue("15m") Duration window,
    @Min(1) @DefaultValue("10") int maxFailuresPerUsername,
    @Min(1) @DefaultValue("50") int maxFailuresPerClient) {}
