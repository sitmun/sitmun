package org.sitmun.authorization.proxy.ogc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.sitmun.authorization.proxy.ogc.OgcRequestNames.Operation.GET_FEATURE;
import static org.sitmun.authorization.proxy.ogc.OgcRequestNames.Operation.GET_FEATURE_INFO;
import static org.sitmun.authorization.proxy.ogc.OgcRequestNames.Operation.GET_MAP;
import static org.sitmun.authorization.proxy.ogc.OgcRequestNames.Operation.GET_PROPERTY_VALUE;
import static org.sitmun.authorization.proxy.ogc.OgcRequestNames.Operation.OTHER;

import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("Field reads")
class FieldReadsTest {

  private static final List<String> READABLE = List.of("code", "place", "geom");
  private static final Set<String> NAMES = Set.copyOf(READABLE);

  private static String getFeature(String query) {
    return "<wfs:GetFeature service=\"WFS\" version=\"2.0.0\""
        + " xmlns:wfs=\"http://www.opengis.net/wfs/2.0\" xmlns:fes=\"http://www.opengis.net/fes/2.0\">"
        + "<wfs:Query typeNames=\"app:point\">"
        + query
        + "</wfs:Query></wfs:GetFeature>";
  }

  private static String like(String property) {
    return "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:PropertyIsLike"
        + " wildCard=\"*\" singleChar=\".\" escapeChar=\"!\"><fes:ValueReference>"
        + property
        + "</fes:ValueReference><fes:Literal>h*</fes:Literal></fes:PropertyIsLike></fes:Filter>";
  }

  private static boolean get(Object operation, Map<String, String> parameters) {
    return FieldReads.allowed((OgcRequestNames.Operation) operation, parameters, null, NAMES);
  }

  @Test
  @DisplayName("a GetFeature may name only readable fields, in projection, filter or sort")
  void getFeatureNames() {
    assertThat(get(GET_FEATURE, Map.of("PROPERTYNAME", "app:code,geom"))).isTrue();
    assertThat(get(GET_FEATURE, Map.of("PROPERTYNAME", "code,secret"))).isFalse();
    assertThat(get(GET_FEATURE, Map.of("propertyName", "(code)(place)"))).isFalse();
    assertThat(get(GET_FEATURE, Map.of("SORTBY", "code DESC,place A"))).isTrue();
    assertThat(get(GET_FEATURE, Map.of("SORTBY", "secret ASC"))).isFalse();
    assertThat(get(GET_FEATURE, Map.of("FILTER", like("code")))).isTrue();
    assertThat(get(GET_FEATURE, Map.of("FILTER", like("app:secret")))).isFalse();
    assertThat(get(GET_FEATURE, Map.of("FILTER", like("code/secret")))).isFalse();
    assertThat(get(GET_FEATURE, Map.of("FILTER", "<fes:Filter>"))).isFalse();
    assertThat(get(GET_FEATURE, Map.of("CQL_FILTER", "code = 'x'"))).isFalse();
    assertThat(get(GET_FEATURE, Map.of("TYPENAMES", "app:point,app:other"))).isFalse();
    assertThat(get(GET_MAP, Map.of("CQL_FILTER", "secret = 'x'"))).isFalse();
    assertThat(get(GET_MAP, Map.of("LAYERS", "app:point"))).isTrue();
  }

  @Test
  @DisplayName("a POST GetFeature or GetPropertyValue names only readable fields")
  void bodies() {
    assertThat(FieldReads.allowed(GET_FEATURE, Map.of(), getFeature(like("code")), NAMES)).isTrue();
    assertThat(FieldReads.allowed(GET_FEATURE, Map.of(), getFeature(like("secret")), NAMES))
        .isFalse();
    assertThat(
            FieldReads.allowed(
                GET_FEATURE,
                Map.of(),
                getFeature("<wfs:PropertyName>secret</wfs:PropertyName>"),
                NAMES))
        .isFalse();
    String value =
        "<wfs:GetPropertyValue service=\"WFS\" version=\"2.0.0\" valueReference=\"%s\""
            + " xmlns:wfs=\"http://www.opengis.net/wfs/2.0\"><wfs:Query typeNames=\"app:point\"/>"
            + "</wfs:GetPropertyValue>";
    assertThat(FieldReads.allowed(GET_PROPERTY_VALUE, Map.of(), value.formatted("code"), NAMES))
        .isTrue();
    assertThat(FieldReads.allowed(GET_PROPERTY_VALUE, Map.of(), value.formatted("secret"), NAMES))
        .isFalse();
    assertThat(get(GET_PROPERTY_VALUE, Map.of("VALUEREFERENCE", "code"))).isTrue();
    assertThat(get(GET_PROPERTY_VALUE, Map.of("VALUEREFERENCE", "secret"))).isFalse();
    assertThat(get(OTHER, Map.of("REQUEST", "LockFeature"))).isFalse();
  }

  @Test
  @DisplayName("GetFeatureInfo must ask for JSON or GML")
  void featureInfoFormat() {
    assertThat(get(GET_FEATURE_INFO, Map.of("INFO_FORMAT", "application/json"))).isTrue();
    assertThat(get(GET_FEATURE_INFO, Map.of("INFO_FORMAT", "application/vnd.ogc.gml/3.1.1")))
        .isTrue();
    assertThat(get(GET_FEATURE_INFO, Map.of("INFOFORMAT", "application/json"))).isTrue();
    assertThat(get(GET_FEATURE_INFO, Map.of("INFO_FORMAT", "text/html"))).isFalse();
    assertThat(get(GET_FEATURE_INFO, Map.of())).isFalse();
  }

  @Test
  @DisplayName("a read without a projection gets the readable fields")
  void projection() {
    assertThat(FieldReads.propertyName(GET_FEATURE, Map.of(), null, READABLE))
        .contains("code,place,geom");
    assertThat(FieldReads.propertyName(GET_FEATURE, Map.of("PROPERTYNAME", "code"), null, READABLE))
        .isEmpty();
    assertThat(FieldReads.propertyName(GET_FEATURE, Map.of(), getFeature(""), READABLE)).isEmpty();
    String projected = FieldReads.project(getFeature(like("code")), READABLE);
    assertThat(projected)
        .contains(
            "<wfs:PropertyName>code</wfs:PropertyName><wfs:PropertyName>place</wfs:PropertyName>"
                + "<wfs:PropertyName>geom</wfs:PropertyName><fes:Filter");
    String chosen = getFeature("<wfs:PropertyName>code</wfs:PropertyName>");
    assertThat(FieldReads.project(chosen, READABLE)).doesNotContain("place");
  }
}
