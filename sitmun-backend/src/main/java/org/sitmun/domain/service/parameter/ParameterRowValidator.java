package org.sitmun.domain.service.parameter;

import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Supplier;
import java.util.stream.Stream;
import org.sitmun.authorization.proxy.ogc.FieldRuleKeys;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.FilterList;
import org.sitmun.authorization.proxy.parameter.FilterLists;
import org.sitmun.authorization.proxy.parameter.ParameterResolver;
import org.sitmun.authorization.proxy.parameter.ParameterRule;
import org.sitmun.authorization.proxy.parameter.ServiceType;
import org.sitmun.authorization.proxy.parameter.StoredRows;
import org.sitmun.authorization.proxy.parameter.Use;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.parameter.CartographyParameter;
import org.sitmun.domain.cartography.parameter.CartographyParameterRepository;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.infrastructure.config.SystemVariableProperties;
import org.sitmun.infrastructure.persistence.exception.BusinessRuleException;
import org.sitmun.infrastructure.web.dto.ProblemTypes;
import org.springframework.stereotype.Component;

/**
 * The admin API checks of a service or layer row: the row alone, then against the stored rows it
 * meets. A row is compared one stored row at a time, so a conflict already stored between two other
 * rows never blocks an unrelated edit. Inactive stored rows and stored rows whose ALLOWED cannot be
 * read take part in no check.
 */
@Component
public class ParameterRowValidator {

  public static final String USE_AND_RULE = "A parameter row needs a use and a rule.";

  private final ServiceParameterRepository serviceRows;
  private final CartographyServiceParameterRepository layerRows;
  private final CartographyParameterRepository layerSettings;
  private final SystemVariableProperties variables;

  public ParameterRowValidator(
      ServiceParameterRepository serviceRows,
      CartographyServiceParameterRepository layerRows,
      CartographyParameterRepository layerSettings,
      SystemVariableProperties variables) {
    this.serviceRows = serviceRows;
    this.layerRows = layerRows;
    this.layerSettings = layerSettings;
    this.variables = variables;
  }

  /**
   * A field rule (an INFO row) hides fields, and a client filter, ENV or VIEWPARAMS value can read
   * them back through a map; so a layer with field rules takes none from a row that lets one in.
   */
  public void check(CartographyParameter setting) {
    Cartography layer = setting.getCartography();
    if (!FieldRuleKeys.INFO.equals(setting.getType()) || layer == null) {
      return;
    }
    Service service = layer.getService();
    String serviceType = service == null ? null : service.getType();
    Stream<String> layerOpen =
        layer.getId() == null
            ? Stream.empty()
            : layerRows.findByCartography_Id(layer.getId()).stream()
                .filter(row -> opens(row.getName(), serviceType, row.getUse(), row.getRule()))
                .map(CartographyServiceParameter::getName);
    Stream<String> serviceOpen =
        service == null || service.getId() == null
            ? Stream.empty()
            : serviceRows.findByService_Id(service.getId()).stream()
                .filter(row -> opens(row.getName(), serviceType, row.getUse(), row.getRule()))
                .map(ServiceParameter::getName);
    Stream.concat(layerOpen, serviceOpen)
        .findFirst()
        .ifPresent(
            name -> {
              throw refusal(
                  "Field rules need "
                      + name
                      + " closed to clients: make its row FIXED or DENY first");
            });
  }

  private static boolean opens(String name, String serviceType, Use use, Control control) {
    return use != null && FieldRuleKeys.opensToClient(name, serviceType, control);
  }

  private static String fieldRuleRefusal(String name, String layer) {
    return name
        + " lets a client value through, and layer "
        + layer
        + " has field rules (INFO rows): use FIXED or DENY";
  }

  /** A layer's WMS filter list holds one filter, or one per layer. */
  private static void requireFilterPerLayer(CartographyServiceParameter row) {
    Cartography layer = row.getCartography();
    if (layer == null || layer.getLayers() == null) {
      return;
    }
    if (!FilterLists.filterKey(row.getName())) {
      return;
    }
    String refusal =
        FilterLists.perLayer(row.getName(), row.getValue(), layer.getLayers().size()).refusal();
    if (refusal != null) {
      throw refusal(refusal);
    }
  }

  /** A NARROW row's list term names a variable the configuration declares as a list. */
  private void requireListVariables(String name, String value) {
    for (String variable : FilterList.variables(value)) {
      if (!variables.getLists().containsKey(variable)) {
        throw refusal(
            name
                + ": #{"
                + variable
                + "} is not declared as a list variable (sitmun.variables.lists)");
      }
    }
  }

  public void check(ServiceParameter row) {
    requireListVariables(row.getName(), row.getValue());
    Service service = row.getService();
    String serviceType = service == null ? null : service.getType();
    ParameterRule rule =
        edited(
            row.getName(),
            row.getType(),
            serviceType,
            row.getUse(),
            row.getRule(),
            row.getValue(),
            row.getAllowed());
    if (service == null || service.getId() == null) {
      return;
    }
    Integer id = service.getId();
    if (opens(row.getName(), serviceType, row.getUse(), row.getRule())) {
      layerSettings.findByCartography_Service_IdAndType(id, FieldRuleKeys.INFO).stream()
          .findFirst()
          .ifPresent(
              setting -> {
                Cartography layer = setting.getCartography();
                throw refusal(
                    fieldRuleRefusal(
                        row.getName(), layer == null ? "?" : String.valueOf(layer.getName())));
              });
    }
    for (ParameterRule sibling :
        stored(
            serviceRows.findByService_Id(id).stream()
                .filter(other -> !Objects.equals(other.getId(), row.getId()))
                .map(other -> fromService(other, serviceType)))) {
      refuseIf(ParameterResolver.validate(List.of(sibling, rule)));
    }
    for (ParameterRule layer :
        stored(
            layerRows.findByCartography_Service_Id(id).stream()
                .map(other -> fromLayer(other, serviceType)))) {
      refuseIf(ParameterResolver.validate(List.of(rule), List.of(layer)));
    }
  }

  public void check(CartographyServiceParameter row) {
    requireListVariables(row.getName(), row.getValue());
    requireFilterPerLayer(row);
    Cartography layer = row.getCartography();
    Service service = layer == null ? null : layer.getService();
    String serviceType = service == null ? null : service.getType();
    ParameterRule rule =
        edited(
            row.getName(),
            row.getType(),
            serviceType,
            row.getUse(),
            row.getRule(),
            row.getValue(),
            row.getAllowed());
    if (layer.getId() != null
        && opens(row.getName(), serviceType, row.getUse(), row.getRule())
        && !layerSettings
            .findByCartography_IdAndType(layer.getId(), FieldRuleKeys.INFO)
            .isEmpty()) {
      throw refusal(fieldRuleRefusal(row.getName(), String.valueOf(layer.getName())));
    }
    if (layer.getId() != null) {
      for (ParameterRule sibling :
          stored(
              layerRows.findByCartography_Id(layer.getId()).stream()
                  .filter(other -> !Objects.equals(other.getId(), row.getId()))
                  .map(other -> fromLayer(other, serviceType)))) {
        refuseIf(ParameterResolver.validate(List.of(sibling, rule)));
      }
    }
    if (service.getId() != null) {
      List<ParameterRule> serviceRules =
          stored(
              serviceRows.findByService_Id(service.getId()).stream()
                  .map(other -> fromService(other, serviceType)));
      refuseIf(ParameterResolver.validate(serviceRules, List.of(rule)));
    }
  }

  private static ParameterRule edited(
      String name,
      String rowType,
      String serviceType,
      Use use,
      Control control,
      String value,
      String allowed) {
    if (use == null || control == null) {
      throw refusal(USE_AND_RULE);
    }
    Optional<ServiceType> type = StoredRows.serviceType(serviceType);
    if (type.isEmpty() || StoredRows.operations(serviceType, rowType).isEmpty()) {
      throw refusal(ServiceParameterEventHandler.TYPE_NOT_ALLOWED.formatted(rowType, serviceType));
    }
    ParameterRule rule;
    try {
      rule = StoredRows.edited(name, rowType, serviceType, use, control, value, allowed);
    } catch (IllegalArgumentException e) {
      throw refusal(name + ": the client values allowed cannot be read");
    }
    refuseIf(ParameterResolver.validate(rule, type.get()));
    return rule;
  }

  private static Supplier<Optional<ParameterRule>> fromService(
      ServiceParameter row, String serviceType) {
    return () ->
        StoredRows.stored(
            row.getName(),
            row.getType(),
            serviceType,
            row.getUse(),
            row.getRule(),
            row.getValue(),
            row.getAllowed());
  }

  private static Supplier<Optional<ParameterRule>> fromLayer(
      CartographyServiceParameter row, String serviceType) {
    return () ->
        StoredRows.stored(
            row.getName(),
            row.getType(),
            serviceType,
            row.getUse(),
            row.getRule(),
            row.getValue(),
            row.getAllowed());
  }

  private static List<ParameterRule> stored(Stream<Supplier<Optional<ParameterRule>>> rows) {
    return rows.flatMap(
            row -> {
              try {
                return row.get().stream();
              } catch (IllegalArgumentException unreadable) {
                return Stream.empty();
              }
            })
        .toList();
  }

  private static void refuseIf(Optional<String> reason) {
    reason.ifPresent(
        message -> {
          throw refusal(message);
        });
  }

  private static BusinessRuleException refusal(String message) {
    return new BusinessRuleException(ProblemTypes.DATA_INTEGRITY_VIOLATION, message);
  }
}
