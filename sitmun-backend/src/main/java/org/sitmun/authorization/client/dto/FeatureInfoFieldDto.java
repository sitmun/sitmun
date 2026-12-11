package org.sitmun.authorization.client.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class FeatureInfoFieldDto {
  String name;
  String label;
  String format;
  Integer order;
  Integer fractionDigits;
  Boolean padFractionDigits;
  String dateStyle;
  Integer maxWidth;
  Integer maxHeight;

  /** Shown when the viewer queries or edits the layer. Sent only when true. */
  Boolean show;

  /** The user may change the field when editing. Sent only when true. */
  Boolean edit;

  /** A new feature needs a value from the user: required, with no default. Sent only when true. */
  Boolean required;
}
