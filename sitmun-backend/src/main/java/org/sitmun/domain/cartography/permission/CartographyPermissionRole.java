package org.sitmun.domain.cartography.permission;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.io.Serializable;
import java.util.Objects;
import lombok.*;
import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;
import org.sitmun.domain.role.Role;
import org.springframework.data.domain.Persistable;

/**
 * A role on a layer permission, with the access the role has to the permission's layers: {@link
 * #READ} or {@link #READ_WRITE}. When a layer reaches a role through several permissions, the
 * highest access wins.
 */
@Entity
@Table(name = "STM_ROL_GGI")
@Getter
@Setter
@NoArgsConstructor
public class CartographyPermissionRole implements Persistable<CartographyPermissionRole.Key> {

  public static final String READ = "read";

  public static final String READ_WRITE = "readWrite";

  @EmbeddedId @JsonIgnore private Key id = new Key();

  @MapsId("permissionId")
  @ManyToOne(optional = false)
  @JoinColumn(name = "RGG_GGIID", foreignKey = @ForeignKey(name = "STM_RGG_FK_GGI"))
  @OnDelete(action = OnDeleteAction.CASCADE)
  @NotNull
  private CartographyPermission permission;

  @MapsId("roleId")
  @ManyToOne(optional = false)
  @JoinColumn(name = "RGG_ROLEID", foreignKey = @ForeignKey(name = "STM_RGG_FK_ROL"))
  @OnDelete(action = OnDeleteAction.CASCADE)
  @NotNull
  private Role role;

  /** {@code read} or {@code readWrite}. */
  @Column(name = "RGG_ACCESS", length = 10, nullable = false)
  @NotNull
  @Pattern(regexp = READ + "|" + READ_WRITE)
  private String access = READ;

  /** Spring Data saves a new link with persist, so {@link MapsId} derives its key. */
  @Transient @JsonIgnore private boolean persisted;

  public CartographyPermissionRole(CartographyPermission permission, Role role, String access) {
    this.permission = permission;
    this.role = role;
    this.access = access;
  }

  @JsonIgnore
  public boolean isReadWrite() {
    return READ_WRITE.equals(access);
  }

  @Override
  @JsonIgnore
  public boolean isNew() {
    return !persisted;
  }

  @PostLoad
  @PostPersist
  void markPersisted() {
    persisted = true;
  }

  @Override
  public boolean equals(Object obj) {
    return this == obj
        || (obj instanceof CartographyPermissionRole other
            && id.permissionId != null
            && Objects.equals(id, other.id));
  }

  @Override
  public int hashCode() {
    return getClass().hashCode();
  }

  /** Composite key: permission id and role id. Its request id is {@code <permission>-<role>}. */
  @Embeddable
  @Getter
  @Setter
  @NoArgsConstructor
  @AllArgsConstructor
  @EqualsAndHashCode
  public static class Key implements Serializable {

    @Column(name = "RGG_GGIID", nullable = false)
    private Integer permissionId;

    @Column(name = "RGG_ROLEID", nullable = false)
    private Integer roleId;

    @Override
    public String toString() {
      return permissionId + "-" + roleId;
    }

    /** Reads {@code <permission>-<role>}; null when the text is not two ids. */
    public static Key parse(String text) {
      String[] parts = text.split("-", -1);
      if (parts.length != 2) {
        return null;
      }
      try {
        return new Key(Integer.valueOf(parts[0]), Integer.valueOf(parts[1]));
      } catch (NumberFormatException e) {
        return null;
      }
    }
  }
}
