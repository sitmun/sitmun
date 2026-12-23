package org.sitmun.infrastructure.security.password.service;

import static org.assertj.core.api.Assertions.assertThat;

import io.github.bucket4j.TimeMeter;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("Password reset limiter")
class PasswordResetLimiterTest {

  private final ManualClock clock = new ManualClock();

  @Test
  @DisplayName("A spent limit gets one request back every window / limit")
  void refillAndRetryAfter() {
    var limiter = limiter(true);
    for (int i = 0; i < 5; i++) {
      assertThat(limiter.retryAfterSeconds("user@example.org")).isEmpty();
    }

    assertThat(limiter.retryAfterSeconds("user@example.org")).hasValue(180);
    clock.advance(Duration.ofSeconds(179));
    assertThat(limiter.retryAfterSeconds("user@example.org")).hasValue(1);
    clock.advance(Duration.ofSeconds(1));
    assertThat(limiter.retryAfterSeconds("user@example.org")).isEmpty();
    assertThat(limiter.retryAfterSeconds("user@example.org")).hasValue(180);
  }

  @Test
  @DisplayName("The sweep drops many idle emails and keeps a spent one")
  void sweep() {
    var limiter = limiter(true);
    for (int i = 0; i < 10_000; i++) {
      limiter.retryAfterSeconds("user" + i + "@example.org");
    }
    for (int i = 0; i < 6; i++) {
      limiter.retryAfterSeconds("spent@example.org");
    }
    assertThat(limiter.trackedEmails()).isEqualTo(10_001);

    clock.advance(Duration.ofMinutes(3));
    limiter.evictFullBuckets();
    assertThat(limiter.trackedEmails()).isEqualTo(1);

    clock.advance(Duration.ofMinutes(12));
    limiter.evictFullBuckets();
    assertThat(limiter.trackedEmails()).isZero();
  }

  @Test
  @DisplayName("With enabled false every request is allowed and none is kept")
  void disabled() {
    var limiter = limiter(false);
    for (int i = 0; i < 20; i++) {
      assertThat(limiter.retryAfterSeconds("user@example.org")).isEmpty();
    }
    assertThat(limiter.trackedEmails()).isZero();
  }

  private PasswordResetLimiter limiter(boolean enabled) {
    return new PasswordResetLimiter(
        new PasswordResetRateLimitProperties(enabled, Duration.ofMinutes(15), 5), clock);
  }

  private static final class ManualClock implements TimeMeter {
    private final AtomicLong nanos = new AtomicLong();

    void advance(Duration duration) {
      nanos.addAndGet(duration.toNanos());
    }

    @Override
    public long currentTimeNanos() {
      return nanos.get();
    }

    @Override
    public boolean isWallClockBased() {
      return false;
    }
  }
}
