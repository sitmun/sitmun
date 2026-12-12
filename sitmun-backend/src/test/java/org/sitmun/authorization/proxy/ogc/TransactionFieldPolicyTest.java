package org.sitmun.authorization.proxy.ogc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class TransactionFieldPolicyTest {

  private static String schema(String gml, String geometryType) {
    return """
        <xsd:schema xmlns:cat="http://sitmun.e2e/catalunya" xmlns:gml="%s"
            xmlns:xsd="http://www.w3.org/2001/XMLSchema" targetNamespace="http://sitmun.e2e/catalunya">
          <xsd:complexType name="municipisType"><xsd:complexContent>
            <xsd:extension base="gml:AbstractFeatureType"><xsd:sequence>
              <xsd:element minOccurs="0" name="geom" type="gml:%s"/>
              <xsd:element minOccurs="0" name="nommuni" type="xsd:string"/>
            </xsd:sequence></xsd:extension>
          </xsd:complexContent></xsd:complexType>
          <xsd:element name="municipis" substitutionGroup="gml:_Feature" type="cat:municipisType"/>
        </xsd:schema>
        """
        .formatted(gml, geometryType);
  }

  @Test
  @DisplayName("GeoServer schemas of WFS 1.0, 1.1 and 2.0 give the same namespace and geometry")
  void anyWfsVersion() {
    TransactionFieldPolicy.FeatureType expected =
        new TransactionFieldPolicy.FeatureType("http://sitmun.e2e/catalunya", Set.of("geom"));
    assertThat(
            TransactionFieldPolicy.parse(
                schema("http://www.opengis.net/gml/3.2", "MultiSurfacePropertyType"), "municipis"))
        .contains(expected);
    assertThat(
            TransactionFieldPolicy.parse(
                schema("http://www.opengis.net/gml", "MultiSurfacePropertyType"), "municipis"))
        .contains(expected);
    assertThat(
            TransactionFieldPolicy.parse(
                schema("http://www.opengis.net/gml", "MultiPolygonPropertyType"), "municipis"))
        .contains(expected);
  }

  @Test
  @DisplayName(
      "An XSD in the default namespace is read; a non-schema or a schema without namespace is not")
  void otherDocuments() {
    String defaultNamespace =
        """
        <schema xmlns="http://www.w3.org/2001/XMLSchema" xmlns:gml="http://www.opengis.net/gml/3.2"
            targetNamespace="urn:x"><element name="g" type="gml:PointPropertyType"/></schema>
        """;
    assertThat(TransactionFieldPolicy.parse(defaultNamespace, "t"))
        .contains(new TransactionFieldPolicy.FeatureType("urn:x", Set.of("g")));
    assertThat(TransactionFieldPolicy.parse("<ServiceExceptionReport/>", "t")).isEmpty();
    assertThat(
            TransactionFieldPolicy.parse(
                "<xsd:schema xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\"/>", "t"))
        .isEmpty();
  }
}
