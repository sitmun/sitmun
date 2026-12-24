package org.sitmun.infrastructure.security.password.service;

import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.sitmun.infrastructure.config.Profiles;
import org.sitmun.infrastructure.security.password.exception.EmailTemplateException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.mail.MailException;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.stereotype.Service;

/**
 * Sends the password reset codes in the background, so a request does not wait for the mail server.
 * A failure is only logged.
 */
@Slf4j
@Service
@Profile(Profiles.MAIL)
public class PasswordResetMailSender {

  private final MailService mailService;
  private final String from;

  /** Not a bean: Spring Boot would take it as the executor that starts JPA. */
  private final ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();

  public PasswordResetMailSender(
      MailService mailService, @Value("${sitmun.recover-password.mail.from}") String from) {
    this.mailService = mailService;
    this.from = from;
    executor.setThreadNamePrefix("password-reset-mail-");
    executor.setCorePoolSize(4);
    executor.setWaitForTasksToCompleteOnShutdown(true);
    executor.setAwaitTerminationSeconds(15);
    executor.initialize();
  }

  /** Queues the mail with the code and returns at once. */
  public void send(String email, String codeOTP) {
    executor.execute(() -> sendNow(email, codeOTP));
  }

  private void sendNow(String email, String codeOTP) {
    try {
      mailService.sendEmail(from, email, mailService.buildForgotPasswordEmail(codeOTP));
    } catch (MailException | EmailTemplateException e) {
      log.error("The password-reset code could not be sent", e);
    }
  }

  /** Sends the codes already queued before the server stops. */
  @PreDestroy
  void stop() {
    executor.shutdown();
  }
}
