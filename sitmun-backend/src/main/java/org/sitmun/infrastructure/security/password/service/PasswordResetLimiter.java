package org.sitmun.infrastructure.security.password.service;

import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;
import io.github.bucket4j.TimeMeter;
import java.util.Locale;
import java.util.Map;
import java.util.OptionalLong;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import org.sitmun.infrastructure.config.Profiles;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Counts password-reset requests per email, in memory on this node. It never looks the email up, so
 * its answer does not show whether a user has it.
 */
@Component
@Profile(Profiles.MAIL)
@EnableConfigurationProperties(PasswordResetRateLimitProperties.class)
public class PasswordResetLimiter {

  private final PasswordResetRateLimitProperties properties;
  private final TimeMeter clock;
  private final Map<String, Bucket> byEmail = new ConcurrentHashMap<>();

  @Autowired
  public PasswordResetLimiter(PasswordResetRateLimitProperties properties) {
    this(properties, TimeMeter.SYSTEM_MILLISECONDS);
  }

  PasswordResetLimiter(PasswordResetRateLimitProperties properties, TimeMeter clock) {
    this.properties = properties;
    this.clock = clock;
  }

  /** Counts one request for {@code email}. A result means refused, with the seconds to wait. */
  public OptionalLong retryAfterSeconds(String email) {
    if (!properties.enabled()) {
      return OptionalLong.empty();
    }
    ConsumptionProbe probe =
        byEmail
            .computeIfAbsent(email.trim().toLowerCase(Locale.ROOT), key -> bucket())
            .tryConsumeAndReturnRemaining(1);
    return probe.isConsumed()
        ? OptionalLong.empty()
        : OptionalLong.of(
            Math.max(
                1, TimeUnit.NANOSECONDS.toSeconds(probe.getNanosToWaitForRefill() + 999_999_999L)));
  }

  /** Drops buckets that have refilled, so idle emails do not pile up. */
  @Scheduled(fixedDelay = 1, timeUnit = TimeUnit.MINUTES)
  void evictFullBuckets() {
    byEmail.values().removeIf(b -> b.getAvailableTokens() >= properties.maxRequestsPerEmail());
  }

  int trackedEmails() {
    return byEmail.size();
  }

  private Bucket bucket() {
    int requests = properties.maxRequestsPerEmail();
    return Bucket.builder()
        .withCustomTimePrecision(clock)
        .addLimit(limit -> limit.capacity(requests).refillGreedy(requests, properties.window()))
        .build();
  }
}
