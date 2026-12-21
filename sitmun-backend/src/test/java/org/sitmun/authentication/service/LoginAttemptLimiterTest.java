package org.sitmun.authentication.service;

import static org.assertj.core.api.Assertions.assertThat;

import io.github.bucket4j.TimeMeter;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.OptionalLong;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("Login attempt limiter")
class LoginAttemptLimiterTest {

  private final ManualClock clock = new ManualClock();

  @Test
  @DisplayName("A login refused by the client limit leaves the username's count unchanged")
  void clientRefusalRefundsTheUsername() {
    var limiter = limiter(3, 1);
    assertAllowed(limiter.begin("other", "192.0.2.1"));

    assertRefused(limiter.begin("victim", "192.0.2.1"));

    for (int i = 0; i < 3; i++) {
      assertAllowed(limiter.begin("victim", "192.0.2." + (10 + i)));
    }
    assertRefused(limiter.begin("victim", "192.0.2.20"));
  }

  @Test
  @DisplayName("Usernames differing only in case or surrounding spaces share one count")
  void usernamesAreNormalized() {
    var limiter = limiter(3, 50);
    assertAllowed(limiter.begin("Admin", "192.0.2.1"));
    assertAllowed(limiter.begin(" admin ", "192.0.2.2"));
    assertAllowed(limiter.begin("admin", "192.0.2.3"));

    assertRefused(limiter.begin("ADMIN", "192.0.2.4"));
  }

  @Test
  @DisplayName("A spent limit gets one failure back every window / limit, all after the window")
  void refillAndRetryAfter() {
    var limiter = limiter(10, 50);
    for (int i = 0; i < 10; i++) {
      assertAllowed(limiter.begin("user", "192.0.2." + i));
    }

    assertThat(limiter.begin("user", "192.0.2.100").retryAfterSeconds()).hasValue(90);
    clock.advance(Duration.ofSeconds(89));
    assertThat(limiter.begin("user", "192.0.2.101").retryAfterSeconds()).hasValue(1);
    clock.advance(Duration.ofSeconds(1));
    assertAllowed(limiter.begin("user", "192.0.2.102"));
    assertRefused(limiter.begin("user", "192.0.2.103"));

    clock.advance(Duration.ofMinutes(15));
    for (int i = 0; i < 10; i++) {
      assertAllowed(limiter.begin("user", "192.0.2." + (110 + i)));
    }
    assertRefused(limiter.begin("user", "192.0.2.200"));
  }

  @Test
  @DisplayName("Parallel attempts for one username never pass more than the limit")
  void parallelAttempts() throws Exception {
    var limiter = limiter(3, 1000);
    int threads = 64;
    ExecutorService pool = Executors.newFixedThreadPool(threads);
    try {
      var start = new CountDownLatch(1);
      List<Callable<Boolean>> tasks = new ArrayList<>();
      for (int i = 0; i < threads; i++) {
        String client = "192.0.2." + i;
        tasks.add(
            () -> {
              start.await();
              return limiter.begin("user", client).retryAfterSeconds().isEmpty();
            });
      }
      List<Future<Boolean>> results = new ArrayList<>();
      for (Callable<Boolean> task : tasks) {
        results.add(pool.submit(task));
      }
      start.countDown();
      int allowed = 0;
      for (Future<Boolean> result : results) {
        if (result.get(10, TimeUnit.SECONDS)) {
          allowed++;
        }
      }
      assertThat(allowed).isEqualTo(3);
    } finally {
      pool.shutdownNow();
    }
  }

  @Test
  @DisplayName("With enabled false every attempt is allowed")
  void disabled() {
    var limiter =
        new LoginAttemptLimiter(
            new LoginRateLimitProperties(false, Duration.ofMinutes(15), 1, 1), clock);
    for (int i = 0; i < 20; i++) {
      assertAllowed(limiter.begin("user", "192.0.2.1"));
    }
    assertThat(limiter.trackedKeys()).isZero();
  }

  @Test
  @DisplayName("The sweep keeps a partly spent count and drops a refilled one")
  void sweep() {
    var limiter = limiter(3, 50);
    assertAllowed(limiter.begin("user", "192.0.2.1"));

    limiter.evictFullBuckets();
    assertAllowed(limiter.begin("user", "192.0.2.2"));
    assertAllowed(limiter.begin("user", "192.0.2.3"));
    assertRefused(limiter.begin("user", "192.0.2.4"));

    clock.advance(Duration.ofMinutes(15));
    limiter.evictFullBuckets();
    assertThat(limiter.trackedKeys()).isZero();
  }

  private LoginAttemptLimiter limiter(int perUsername, int perClient) {
    return new LoginAttemptLimiter(
        new LoginRateLimitProperties(true, Duration.ofMinutes(15), perUsername, perClient), clock);
  }

  private static void assertAllowed(LoginAttemptLimiter.Attempt attempt) {
    assertThat(attempt.retryAfterSeconds()).isEqualTo(OptionalLong.empty());
  }

  private static void assertRefused(LoginAttemptLimiter.Attempt attempt) {
    assertThat(attempt.retryAfterSeconds()).isPresent();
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
