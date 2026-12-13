package org.sitmun.domain.cartography.parameter;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.ForeignKey;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PostLoad;
import jakarta.persistence.Table;
import jakarta.persistence.TableGenerator;
import jakarta.persistence.Transient;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.Objects;
import lombok.AccessLevel;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.Length;
import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.Use;
import org.sitmun.domain.CodeListsConstants;
import org.sitmun.domain.PersistenceConstants;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.infrastructure.persistence.type.codelist.CodeList;

/** Fixed OGC parameter applied when a proxied cartography is requested. */
@Entity
@Table(name = "STM_PAR_GS")
@Builder
@Getter
@Setter
@AllArgsConstructor(access = AccessLevel.PRIVATE)
public class CartographyServiceParameter {

  @TableGenerator(
      name = "STM_PAR_GS_GEN",
      table = "STM_SEQUENCE",
      pkColumnName = "SEQ_NAME",
      valueColumnName = "SEQ_COUNT",
      pkColumnValue = "GS_ID",
      allocationSize = 1)
  @Id
  @GeneratedValue(strategy = GenerationType.TABLE, generator = "STM_PAR_GS_GEN")
  @Column(name = "GS_ID", nullable = false)
  private Integer id;

  @Column(name = "GS_NAME", length = PersistenceConstants.IDENTIFIER, nullable = false)
  @NotBlank
  private String name;

  @Column(name = "GS_VALUE", length = PersistenceConstants.LONG_VALUE)
  @Size(max = PersistenceConstants.LONG_VALUE)
  private String value;

  @Column(name = "GS_TYPE", length = PersistenceConstants.IDENTIFIER, nullable = false)
  @CodeList(CodeListsConstants.CARTOGRAPHY_SERVICE_PARAMETER_TYPE)
  @NotNull
  private String type;

  /** Who acts on the row: the request, the viewer, or both. Null on a row 1.3.1 left inactive. */
  @Column(name = "GS_USE", length = PersistenceConstants.IDENTIFIER)
  @Enumerated(EnumType.STRING)
  @Builder.Default
  private Use use = Use.REQUEST;

  /** Who decides the value. Null on a row 1.3.1 left inactive. */
  @Column(name = "GS_RULE", length = PersistenceConstants.IDENTIFIER)
  @Enumerated(EnumType.STRING)
  @Builder.Default
  private Control rule = Control.FIXED;

  /** The client values allowed, as stored JSON text; read by ParameterResolver, never here. */
  @Column(name = "GS_ALLOWED", length = Length.LONG32)
  private String allowed;

  @ManyToOne(optional = false)
  @NotNull
  @OnDelete(action = OnDeleteAction.CASCADE)
  @JoinColumn(name = "GS_GEOID", foreignKey = @ForeignKey(name = "STM_GS_FK_GEO"))
  private Cartography cartography;

  @JsonIgnore @Transient private Use storedUse;

  @JsonIgnore @Transient private Control storedRule;

  @JsonIgnore @Transient private String storedAllowed;

  @JsonIgnore @Transient private boolean loaded;

  /**
   * Leaves use and rule null, unlike the builder, so a PUT that omits them can be told apart: the
   * admin API reads the payload into a new instance and copies every property.
   */
  public CartographyServiceParameter() {}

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
    if (!(obj instanceof CartographyServiceParameter other)) {
      return false;
    }
    return Objects.equals(id, other.getId());
  }

  @Override
  public int hashCode() {
    return getClass().hashCode();
  }
}
