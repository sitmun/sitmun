package org.sitmun.infrastructure.security.password.service;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * Limit on the password-reset requests for one email. It allows {@code maxRequestsPerEmail}, then
 * refills one request every {@code window / maxRequestsPerEmail}.
 */
@Validated
@ConfigurationProperties(prefix = "sitmun.recover-password.rate-limit")
public record PasswordResetRateLimitProperties(
    @DefaultValue("true") boolean enabled,
    @NotNull @DefaultValue("15m") Duration window,
    @Min(1) @DefaultValue("5") int maxRequestsPerEmail) {}
