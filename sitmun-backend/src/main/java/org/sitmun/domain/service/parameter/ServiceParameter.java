package org.sitmun.domain.service.parameter;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonView;
import jakarta.persistence.*;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.Objects;
import lombok.*;
import org.hibernate.Length;
import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;
import org.sitmun.authorization.client.dto.ClientConfigurationViews;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.Use;
import org.sitmun.domain.CodeListsConstants;
import org.sitmun.domain.PersistenceConstants;
import org.sitmun.domain.service.Service;
import org.sitmun.infrastructure.persistence.type.codelist.CodeList;

/** Service parameter. */
@Entity
@Table(name = "STM_PAR_SER")
@Builder
@Getter
@Setter
@AllArgsConstructor(access = AccessLevel.PRIVATE)
public class ServiceParameter {

  /** Unique identifier. */
  @TableGenerator(
      name = "STM_PAR_SER_GEN",
      table = "STM_SEQUENCE",
      pkColumnName = "SEQ_NAME",
      valueColumnName = "SEQ_COUNT",
      pkColumnValue = "PSE_ID",
      allocationSize = 1)
  @Id
  @GeneratedValue(strategy = GenerationType.TABLE, generator = "STM_PAR_SER_GEN")
  @Column(name = "PSE_ID", nullable = false)
  @JsonView(ClientConfigurationViews.ApplicationTerritory.class)
  private Integer id;

  /** Parameter name. */
  @Column(name = "PSE_NAME", length = PersistenceConstants.IDENTIFIER, nullable = false)
  @NotBlank
  @JsonView(ClientConfigurationViews.ApplicationTerritory.class)
  private String name;

  /** Parameter value. */
  @Column(name = "PSE_VALUE", length = PersistenceConstants.LONG_VALUE)
  @Size(max = PersistenceConstants.LONG_VALUE)
  @JsonView(ClientConfigurationViews.ApplicationTerritory.class)
  private String value;

  /** Parameter type. */
  @Column(name = "PSE_TYPE", length = 250)
  @Size(max = 250)
  @CodeList(CodeListsConstants.SERVICE_PARAMETER_TYPE)
  @JsonView(ClientConfigurationViews.ApplicationTerritory.class)
  private String type;

  /** Who acts on the row: the request, the viewer, or both. Null on a row 1.3.1 left inactive. */
  @Column(name = "PSE_USE", length = PersistenceConstants.IDENTIFIER)
  @Enumerated(EnumType.STRING)
  @Builder.Default
  private Use use = Use.REQUEST;

  /** Who decides the value. Null on a row 1.3.1 left inactive. */
  @Column(name = "PSE_RULE", length = PersistenceConstants.IDENTIFIER)
  @Enumerated(EnumType.STRING)
  @Builder.Default
  private Control rule = Control.FIXED;

  /** The client values allowed, as stored JSON text; read by ParameterResolver, never here. */
  @Column(name = "PSE_ALLOWED", length = Length.LONG32)
  private String allowed;

  /** Service that applies this parameter. */
  @ManyToOne(optional = false)
  @NotNull
  @OnDelete(action = OnDeleteAction.CASCADE)
  @JoinColumn(name = "PSE_SERID", foreignKey = @ForeignKey(name = "STM_PSE_FK_SER"))
  private Service service;

  @JsonIgnore @Transient private Use storedUse;

  @JsonIgnore @Transient private Control storedRule;

  @JsonIgnore @Transient private String storedAllowed;

  @JsonIgnore @Transient private boolean loaded;

  /**
   * Leaves use and rule null, unlike the builder, so a PUT that omits them can be told apart: the
   * admin API reads the payload into a new instance and copies every property.
   */
  public ServiceParameter() {}

  @PostLoad
  public void postLoad() {
    loaded = true;
    storedUse = use;
    storedRule = rule;
    storedAllowed = allowed;
  }

  /**
   * A row sent without use and rule, as a 1.3.0 admin sends it, keeps the stored ones and the
   * stored constraint; a new one is REQUEST, FIXED, the 1.3.0 meaning.
   */
  public void keepRuleWhenOmitted() {
    if (use != null || rule != null) {
      return;
    }
    if (loaded) {
      use = storedUse;
      rule = storedRule;
      allowed = allowed == null ? storedAllowed : allowed;
    } else {
      use = Use.REQUEST;
      rule = Control.FIXED;
    }
  }

  @Override
  public boolean equals(Object obj) {
    if (this == obj) {
      return true;
    }

    if (!(obj instanceof ServiceParameter other)) {
      return false;
    }

    return Objects.equals(id, other.getId());
  }

  @Override
  public int hashCode() {
    return getClass().hashCode();
  }
}
