package org.sitmun.domain.cartography.style;

import jakarta.persistence.*;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.Objects;
import lombok.*;
import org.sitmun.domain.PersistenceConstants;
import org.sitmun.domain.StoredFlagListener;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.infrastructure.persistence.type.i18n.I18n;
import org.sitmun.infrastructure.persistence.type.i18n.I18nListener;

/** Geographic Information style. */
@Entity
@EntityListeners({I18nListener.class, StoredFlagListener.class})
@Table(
    name = "STM_STY_GI",
    uniqueConstraints =
        @UniqueConstraint(
            name = "STM_SGI_UK",
            columnNames = {"SGI_GIID", "SGI_NAME"}))
@Builder
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor(access = AccessLevel.PRIVATE)
public class CartographyStyle {

  /** Unique identifier. */
  @TableGenerator(
      name = "STM_STY_GI_GEN",
      table = "STM_SEQUENCE",
      pkColumnName = "SEQ_NAME",
      valueColumnName = "SEQ_COUNT",
      pkColumnValue = "SGI_ID",
      allocationSize = 1)
  @Id
  @GeneratedValue(strategy = GenerationType.TABLE, generator = "STM_STY_GI_GEN")
  @Column(name = "SGI_ID", nullable = false)
  private Integer id;

  /** Style name. */
  @Column(name = "SGI_NAME", length = 80, nullable = false)
  @Size(max = 80)
  @NotBlank
  private String name;

  /** Style title. */
  @Column(name = "SGI_TITLE", length = PersistenceConstants.SHORT_DESCRIPTION)
  @Size(max = PersistenceConstants.SHORT_DESCRIPTION)
  @I18n
  private String title;

  /** Style abstract. */
  @Column(name = "SGI_ABSTRACT", length = PersistenceConstants.SHORT_DESCRIPTION)
  @I18n
  private String description;

  /** Style legend. */
  @Embedded
  @AttributeOverride(name = "width", column = @Column(name = "SGI_LURL_WIDTH"))
  @AttributeOverride(name = "height", column = @Column(name = "SGI_LURL_HEIGHT"))
  @AttributeOverride(name = "format", column = @Column(name = "SGI_LURL_FORMAT"))
  @AttributeOverride(
      name = "onlineResource",
      column = @Column(name = "SGI_LURL_URL", length = PersistenceConstants.URL))
  private LegendURL legendURL;

  /**
   * This is the preferred style. At most one is preferred per Cartography.
   *
   * <p>If more than one is set as preferred, the behaviour is undefined.
   */
  @Column(name = "SGI_DEFAULT", nullable = false)
  @NotNull
  private Boolean defaultStyle;

  /** Cartography that owns the style. */
  @ManyToOne(fetch = FetchType.LAZY)
  @JoinColumn(name = "SGI_GIID", foreignKey = @ForeignKey(name = "STM_SGI_FK_GEO"))
  private Cartography cartography;

  @Override
  public boolean equals(Object obj) {
    if (this == obj) {
      return true;
    }

    if (!(obj instanceof CartographyStyle other)) {
      return false;
    }

    return Objects.equals(id, other.getId());
  }

  @Override
  public int hashCode() {
    return getClass().hashCode();
  }
}
