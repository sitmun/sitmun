package org.sitmun.infrastructure.persistence.type.i18n;

import jakarta.persistence.Id;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PreRemove;
import java.util.Arrays;
import java.util.Locale;
import lombok.extern.slf4j.Slf4j;
import org.hibernate.Hibernate;
import org.springframework.beans.BeansException;
import org.springframework.beans.PropertyAccessorFactory;
import org.springframework.context.ApplicationContext;
import org.springframework.context.ApplicationContextAware;
import org.springframework.lang.NonNull;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

@Component
@Slf4j
public class I18nListener implements ApplicationContextAware {

  private ApplicationContext applicationContext;

  @PostLoad
  public void updateInternationalization(Object target) {
    if (!shouldApplyTranslation()) {
      return;
    }
    applicationContext.getBean(TranslationService.class).updateInternationalization(target);
  }

  /**
   * Deletes the translations of an entity being removed, JPA cascades included. The bulk delete
   * runs before commit, outside Hibernate's remove event, so a rolled back delete keeps them.
   */
  @PreRemove
  public void removeTranslations(Object target) {
    Class<?> type = Hibernate.getClass(target);
    Arrays.stream(type.getDeclaredFields())
        .filter(field -> field.isAnnotationPresent(Id.class))
        .findFirst()
        .map(
            field ->
                (Integer)
                    PropertyAccessorFactory.forDirectFieldAccess(target)
                        .getPropertyValue(field.getName()))
        .ifPresent(
            id -> {
              TranslationRepository translations =
                  applicationContext.getBean(TranslationRepository.class);
              String columns = type.getSimpleName() + ".%";
              TransactionSynchronizationManager.registerSynchronization(
                  new TransactionSynchronization() {
                    @Override
                    public void beforeCommit(boolean readOnly) {
                      translations.deleteByElementAndColumnLike(id, columns);
                    }
                  });
            });
  }

  private boolean shouldApplyTranslation() {
    try {
      ServletRequestAttributes attributes =
          (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
      if (attributes != null) {
        String requestPath = attributes.getRequest().getRequestURI();
        String langParam = attributes.getRequest().getParameter("lang");

        // Apply translation when:
        // 1. Explicit lang parameter is present on a read
        // e.g /api/code-list-values?lang=es&codeListName=territory.scope
        if (langParam != null
            && !langParam.isEmpty()
            && !isMutating(attributes.getRequest().getMethod())) {
          return true;
        }

        // 2. Client configuration endpoints
        // e.g backend/api/config/client
        if (requestPath != null && requestPath.contains("/api/config/client")) {
          return true;
        }
      }
    } catch (Exception e) {
      log.debug("Could not determine request parameters, skipping internationalization", e);
    }
    return false;
  }

  private static boolean isMutating(String method) {
    if (method == null) {
      return false;
    }
    return switch (method.toUpperCase(Locale.ROOT)) {
      case "POST", "PUT", "PATCH", "DELETE" -> true;
      default -> false;
    };
  }

  @Override
  public void setApplicationContext(@NonNull ApplicationContext applicationContext)
      throws BeansException {
    this.applicationContext = applicationContext;
  }
}
