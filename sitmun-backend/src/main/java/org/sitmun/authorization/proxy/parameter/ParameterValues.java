package org.sitmun.authorization.proxy.parameter;

import java.io.StringReader;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

/**
 * What a parameter value says: blank, a filter that selects everything, the feature ids and
 * functions a FILTER names.
 */
public final class ParameterValues {

  private ParameterValues() {}

  /** Letters, marks of nothing, that render as empty space. */
  static final Set<Integer> FILLERS =
      Set.of(0x115F, 0x1160, 0x3164, 0xFFA0, 0x2800, 0x17B4, 0x17B5);

  /** Blank to the eye: no letter, digit, punctuation or symbol, fillers such as U+3164 aside. */
  static boolean blank(String value) {
    return value
        .codePoints()
        .noneMatch(
            cp ->
                !FILLERS.contains(cp)
                    && switch (Character.getType(cp)) {
                      case Character.UPPERCASE_LETTER,
                          Character.LOWERCASE_LETTER,
                          Character.TITLECASE_LETTER,
                          Character.MODIFIER_LETTER,
                          Character.OTHER_LETTER,
                          Character.DECIMAL_DIGIT_NUMBER,
                          Character.LETTER_NUMBER,
                          Character.OTHER_NUMBER,
                          Character.CONNECTOR_PUNCTUATION,
                          Character.DASH_PUNCTUATION,
                          Character.START_PUNCTUATION,
                          Character.END_PUNCTUATION,
                          Character.INITIAL_QUOTE_PUNCTUATION,
                          Character.FINAL_QUOTE_PUNCTUATION,
                          Character.OTHER_PUNCTUATION,
                          Character.MATH_SYMBOL,
                          Character.CURRENCY_SYMBOL,
                          Character.MODIFIER_SYMBOL,
                          Character.OTHER_SYMBOL ->
                          true;
                      default -> false;
                    });
  }

  /** Filters that select everything; a group 2a constraint admitting one opens the key. */
  static final List<String> TAUTOLOGIES = List.of("1=1", "INCLUDE", "' OR '1'='1", "TRUE");

  /** Two literals compared, or one operand compared with itself: true whatever the data. */
  static final Pattern CONSTANT_COMPARISON =
      Pattern.compile(
          "(-?\\d+(?:\\.\\d+)?|'[^']*')\\s*(?:=|<>|!=|<=|>=|<|>)\\s*(-?\\d+(?:\\.\\d+)?|'[^']*')");

  static final Pattern SELF_COMPARISON = Pattern.compile("(\\S+?)\\s*(?:=|<=|>=)\\s*\\1");

  static final Pattern OR = Pattern.compile("(?i)\\s*\\bOR\\b\\s*");

  static final Pattern AND = Pattern.compile("(?i)\\s*\\bAND\\b\\s*");

  /**
   * A filter value that selects every feature of some layer: GeoServer takes one filter per layer,
   * separated by ";"; a filter is a tautology when one OR term is, and a term when all its ANDs
   * are.
   */
  static boolean tautology(String filter) {
    return fesConstant(filter)
        || Stream.of(filter.split(";", -1))
            .anyMatch(
                segment ->
                    blank(segment)
                        || OR.splitAsStream(segment.strip())
                            .anyMatch(
                                term ->
                                    AND.splitAsStream(term)
                                        .map(part -> part.replaceAll("^[\\s(]+|[\\s)]+$", ""))
                                        .allMatch(
                                            part ->
                                                TAUTOLOGIES.stream()
                                                        .anyMatch(part::equalsIgnoreCase)
                                                    || CONSTANT_COMPARISON.matcher(part).matches()
                                                    || SELF_COMPARISON.matcher(part).matches())));
  }

  /**
   * An XML value read as an XML parser reads it: namespaces bound, entities and CDATA decoded,
   * comments and processing instructions ignored, DOCTYPE refused. Empty when it does not parse.
   */
  public static Optional<Document> xml(String value) {
    try {
      var factory = DocumentBuilderFactory.newInstance();
      factory.setNamespaceAware(true);
      factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
      factory.setXIncludeAware(false);
      var builder = factory.newDocumentBuilder();
      builder.setErrorHandler(null);
      return Optional.of(builder.parse(new InputSource(new StringReader(value))));
    } catch (Exception e) {
      return Optional.empty();
    }
  }

  /**
   * The filters a FILTER value holds: one XML filter, or the WFS list form "(f1)(f2)", one per
   * type. Empty when any of them does not parse.
   */
  static Optional<List<Document>> filters(String value) {
    String trimmed = value.strip();
    List<String> parts =
        trimmed.startsWith("(") && trimmed.endsWith(")")
            ? List.of(trimmed.substring(1, trimmed.length() - 1).split("\\)\\s*\\(", -1))
            : List.of(trimmed);
    List<Document> documents =
        parts.stream().map(ParameterValues::xml).flatMap(Optional::stream).toList();
    return documents.size() == parts.size() ? Optional.of(documents) : Optional.empty();
  }

  /**
   * Whether parsed client XML spells a system variable: a character reference such as {@code
   * &#123;} hides {@code #{} from the raw-text guard, and re-serializing writes it out live.
   */
  public static boolean holdsVariable(Element root) {
    return root.getTextContent().contains("#{")
        || Stream.concat(Stream.of(root), elements(root))
            .anyMatch(
                element -> {
                  var attributes = element.getAttributes();
                  for (int i = 0; i < attributes.getLength(); i++) {
                    if (attributes.item(i).getNodeValue().contains("#{")) {
                      return true;
                    }
                  }
                  return false;
                });
  }

  static Stream<Element> elements(Node node) {
    NodeList children = node.getChildNodes();
    return IntStream.range(0, children.getLength())
        .mapToObj(children::item)
        .filter(Element.class::isInstance)
        .map(Element.class::cast)
        .flatMap(child -> Stream.concat(Stream.of(child), elements(child)));
  }

  static String localName(Node node) {
    return node.getLocalName() != null ? node.getLocalName() : node.getNodeName();
  }

  /**
   * An FES comparison that ignores the data: no property operand (Literal 1 = Literal 1), or one
   * property compared with itself. A value that looks like XML and does not parse counts too.
   */
  static boolean fesConstant(String filter) {
    if (!filter.strip().startsWith("<") && !filter.strip().startsWith("(<")) {
      return false;
    }
    return filters(filter)
        .map(
            documents ->
                documents.stream()
                    .flatMap(ParameterValues::elements)
                    .filter(element -> localName(element).startsWith("PropertyIs"))
                    .anyMatch(
                        comparison -> {
                          List<Element> operands =
                              elements(comparison)
                                  .filter(operand -> operand.getParentNode() == comparison)
                                  .toList();
                          List<String> properties =
                              operands.stream()
                                  .filter(
                                      operand ->
                                          Set.of("ValueReference", "PropertyName")
                                              .contains(localName(operand)))
                                  .map(operand -> operand.getTextContent().strip())
                                  .toList();
                          return properties.isEmpty()
                              || (operands.size() == 2
                                  && properties.size() == 2
                                  && properties.get(0).equals(properties.get(1)));
                        }))
        .orElse(true);
  }

  /**
   * The FES elements that name features, and the attribute each names them in (FES 2.0, 1.1, 1.0).
   */
  static final Map<String, String> ID_ELEMENTS =
      Map.of("ResourceId", "rid", "GmlObjectId", "id", "FeatureId", "fid");

  /**
   * Feature ids a value names. In a FILTER only id elements count, by local name, whatever prefix
   * the client binds, so a geometry's gml:id or an xmlns:id declaration is not a feature id.
   */
  static Stream<String> featureIds(String key, String value) {
    if (PlatformRefuseList.ID_KEYS.contains(key)) {
      return Stream.of(value.split(",", -1));
    }
    return key.equals("FILTER")
        ? filters(value).stream()
            .flatMap(List::stream)
            .flatMap(ParameterValues::elements)
            .flatMap(
                element ->
                    IntStream.range(0, element.getAttributes().getLength())
                        .mapToObj(element.getAttributes()::item)
                        .filter(
                            attribute ->
                                !XMLConstants.XMLNS_ATTRIBUTE_NS_URI.equals(
                                    attribute.getNamespaceURI()))
                        // GeoServer's fallback parser reads a FeatureId's first attribute, whatever
                        // its name.
                        .filter(
                            attribute ->
                                localName(element).equals("FeatureId")
                                    || localName(attribute)
                                        .equals(ID_ELEMENTS.get(localName(element)))))
            .map(Node::getNodeValue)
        : Stream.empty();
  }

  /**
   * A feature type is granted as written, or, beside a TYPENAME(S) the server checks ids against,
   * without the workspace prefix of a granted name.
   */
  static boolean grantedType(String type, Set<String> granted, boolean typed) {
    return granted.stream()
        .anyMatch(
            name ->
                name.equals(type) || (typed && name.substring(name.indexOf(':') + 1).equals(type)));
  }

  /**
   * Functions that read outside the grant: another layer (GeoServer's querylayer extension:
   * QueryFunction, QueryLayerFunctionFactory, querySingle, queryCollection) or a file (app-schema).
   */
  static final Set<String> LAYER_FUNCTIONS = Set.of("QUERYSINGLE", "QUERYCOLLECTION", "VOCAB");

  /**
   * GeoTools cuts a name at its first "Function" (DefaultFunctionFactory); a prefixed name
   * ("gs:...") is a WPS process, some of which read layers by name.
   */
  private static boolean layerFunctionName(String name) {
    return LAYER_FUNCTIONS.contains(name)
        || name.contains(":")
        || (name.indexOf("FUNCTION") > 0
            && LAYER_FUNCTIONS.contains(name.substring(0, name.indexOf("FUNCTION"))));
  }

  /** Whether an XML filter, or a whole request body, calls a function that reads outside it. */
  public static boolean layerFunction(String value) {
    return filters(value).stream()
        .flatMap(List::stream)
        .flatMap(ParameterValues::elements)
        .filter(element -> localName(element).equals("Function"))
        // Any attribute, under any prefix: GeoTools reads fes:name or x:name as name when not
        // strict.
        .anyMatch(
            element ->
                IntStream.range(0, element.getAttributes().getLength())
                    .mapToObj(element.getAttributes()::item)
                    .filter(
                        attribute ->
                            !XMLConstants.XMLNS_ATTRIBUTE_NS_URI.equals(
                                attribute.getNamespaceURI()))
                    .map(
                        attribute ->
                            attribute
                                .getNodeValue()
                                .replaceAll(
                                    "^[\\s\\p{Z}\\p{Cc}\\p{Cf}]+|[\\s\\p{Z}\\p{Cc}\\p{Cf}]+$", "")
                                .toUpperCase(Locale.ROOT))
                    .anyMatch(ParameterValues::layerFunctionName));
  }
}
