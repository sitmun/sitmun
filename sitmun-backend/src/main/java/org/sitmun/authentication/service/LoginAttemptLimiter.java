package org.sitmun.authentication.service;

import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;
import io.github.bucket4j.TimeMeter;
import java.util.Locale;
import java.util.Map;
import java.util.OptionalLong;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Counts failed password logins per username and per client address, in memory on this node.
 *
 * <p>An attempt reserves one failure in both buckets before the password is checked, so parallel
 * requests cannot pass a check together; a successful login gives both back. A refused attempt
 * never reaches the password check, so it reveals nothing about the password.
 */
@Component
@EnableConfigurationProperties(LoginRateLimitProperties.class)
public class LoginAttemptLimiter {

  private final LoginRateLimitProperties properties;
  private final TimeMeter clock;
  private final Map<String, Bucket> byUsername = new ConcurrentHashMap<>();
  private final Map<String, Bucket> byClient = new ConcurrentHashMap<>();

  @Autowired
  public LoginAttemptLimiter(LoginRateLimitProperties properties) {
    this(properties, TimeMeter.SYSTEM_MILLISECONDS);
  }

  LoginAttemptLimiter(LoginRateLimitProperties properties, TimeMeter clock) {
    this.properties = properties;
    this.clock = clock;
  }

  /**
   * Reserves one failure for {@code username} and {@code client}. The result is refused when either
   * limit is spent.
   */
  public Attempt begin(String username, String client) {
    if (!properties.enabled()) {
      return Attempt.ALLOWED_UNCOUNTED;
    }
    Bucket user =
        byUsername.computeIfAbsent(
            username.trim().toLowerCase(Locale.ROOT),
            key -> bucket(properties.maxFailuresPerUsername()));
    ConsumptionProbe userProbe = user.tryConsumeAndReturnRemaining(1);
    if (!userProbe.isConsumed()) {
      return Attempt.refused(userProbe.getNanosToWaitForRefill());
    }
    Bucket address =
        byClient.computeIfAbsent(client, key -> bucket(properties.maxFailuresPerClient()));
    ConsumptionProbe clientProbe = address.tryConsumeAndReturnRemaining(1);
    if (!clientProbe.isConsumed()) {
      user.addTokens(1);
      return Attempt.refused(clientProbe.getNanosToWaitForRefill());
    }
    return new Attempt(
        OptionalLong.empty(),
        () -> {
          user.addTokens(1);
          address.addTokens(1);
        });
  }

  /** Drops buckets that have refilled, so idle usernames and addresses do not pile up. */
  @Scheduled(fixedDelay = 1, timeUnit = TimeUnit.MINUTES)
  void evictFullBuckets() {
    byUsername
        .values()
        .removeIf(b -> b.getAvailableTokens() >= properties.maxFailuresPerUsername());
    byClient.values().removeIf(b -> b.getAvailableTokens() >= properties.maxFailuresPerClient());
  }

  int trackedKeys() {
    return byUsername.size() + byClient.size();
  }

  private Bucket bucket(int failures) {
    return Bucket.builder()
        .withCustomTimePrecision(clock)
        .addLimit(limit -> limit.capacity(failures).refillGreedy(failures, properties.window()))
        .build();
  }

  /**
   * Outcome of {@link #begin}. When {@link #retryAfterSeconds} is present the login is refused;
   * otherwise call {@link #release} if the attempt did not fail on the user's credentials.
   */
  public record Attempt(OptionalLong retryAfterSeconds, Runnable release) {

    static final Attempt ALLOWED_UNCOUNTED = new Attempt(OptionalLong.empty(), () -> {});

    static Attempt refused(long nanosToWait) {
      long seconds = Math.max(1, TimeUnit.NANOSECONDS.toSeconds(nanosToWait + 999_999_999L));
      return new Attempt(OptionalLong.of(seconds), () -> {});
    }
  }
}
