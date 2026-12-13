package org.sitmun.authorization.proxy.ogc;

import java.io.StringReader;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Collection;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.xml.stream.XMLInputFactory;
import javax.xml.stream.XMLStreamConstants;
import javax.xml.stream.XMLStreamException;
import javax.xml.stream.XMLStreamReader;

/**
 * Layer names and the OGC operation taken from a proxy request. Parameter names are matched without
 * regard to case. A body that is not well-formed XML, or whose root is not a known WFS element, is
 * rejected so a transaction cannot hide behind another operation name.
 */
public final class OgcRequestNames {

  public enum Operation {
    GET_MAP,
    GET_FEATURE_INFO,
    DESCRIBE_LAYER,
    GET_LEGEND_GRAPHIC,
    GET_CAPABILITIES,
    GET_FEATURE,
    GET_PROPERTY_VALUE,
    DESCRIBE_FEATURE_TYPE,
    GET_TILE,
    TRANSACTION,
    OTHER
  }

  public record View(
      Operation operation,
      Set<String> layers,
      Set<String> queryLayers,
      Set<String> legendLayers,
      Set<String> typeNames,
      Set<String> clientFilterKeys,
      boolean bodyFilter,
      boolean rejected,
      Map<String, String> bodyNamespaces) {

    /**
     * Whether every namespace the body binds to a type's prefix is the one the service declares:
     * the grant names {@code ns:roads}, and a body that binds {@code ns} to another URI reaches
     * another server's {@code roads}.
     */
    public boolean namespacesDeclared(Map<String, String> declared) {
      return bodyNamespaces.entrySet().stream()
          .allMatch(binding -> binding.getValue().equals(declared.get(binding.getKey())));
    }

    /** The same request once its body carries the published filter, joined to its own by And. */
    public View withBodyNarrowed() {
      return new View(
          operation,
          layers,
          queryLayers,
          legendLayers,
          typeNames,
          clientFilterKeys,
          false,
          rejected,
          bodyNamespaces);
    }

    /**
     * A client filter beside published filters is allowed only as a key the backend replaces with
     * the published value, or joins to it; a body filter cannot be replaced, so it never is. A
     * client CQL_FILTER the layer does not publish reaches the resolver as the FILTER it is
     * translated to, which joins it to a NARROW row or refuses it.
     */
    public boolean filterEscapes(Set<String> publishedFilterKeys) {
      Set<String> client =
          publishedFilterKeys.contains("CQL_FILTER")
              ? clientFilterKeys
              : clientFilterKeys.stream()
                  .map(key -> key.equals("CQL_FILTER") ? "FILTER" : key)
                  .collect(java.util.stream.Collectors.toSet());
      return !publishedFilterKeys.isEmpty()
          && (bodyFilter || !publishedFilterKeys.containsAll(client));
    }
  }

  /** Query keys that narrow features the way a layer's published filter does. */
  public static final Set<String> FILTER_KEYS =
      Set.of("FILTER", "CQL_FILTER", "FEATUREID", "RESOURCEID");

  private static final Set<String> TRANSACTION_ACTIONS =
      Set.of("Insert", "Update", "Delete", "Replace");

  private OgcRequestNames() {}

  public static View parse(Map<String, String> parameters, String body) {
    Set<String> layers = values(parameters, "LAYERS");
    Set<String> queryLayers = values(parameters, "QUERY_LAYERS");
    Set<String> legendLayers = values(parameters, "LAYER");
    Set<String> typeNames = new LinkedHashSet<>();
    typeNames.addAll(values(parameters, "TYPENAME"));
    typeNames.addAll(values(parameters, "TYPENAMES"));

    Operation fromQuery = operation(first(parameters, "REQUEST"));
    boolean rejected = false;
    Set<String> clientFilterKeys = filterKeys(parameters == null ? Set.of() : parameters.keySet());
    boolean bodyFilter = false;
    Map<String, String> bodyNamespaces = Map.of();
    Operation fromBody = null;
    if (body != null && !body.isBlank()) {
      try {
        XmlBody parsed = readBody(body);
        fromBody = parsed.operation;
        typeNames.addAll(parsed.typeNames);
        bodyFilter = parsed.filter;
        bodyNamespaces = parsed.namespaces;
        if (parsed.rejected || parsed.operation == Operation.OTHER) {
          rejected = true;
        }
      } catch (XMLStreamException ex) {
        rejected = true;
      }
    }
    if (fromQuery != Operation.OTHER && fromBody != null && fromQuery != fromBody) {
      rejected = true;
    }
    Operation operation = fromBody != null ? fromBody : fromQuery;
    return new View(
        operation,
        layers,
        queryLayers,
        legendLayers,
        typeNames,
        clientFilterKeys,
        bodyFilter,
        rejected,
        bodyNamespaces);
  }

  private static final Pattern XMLNS =
      Pattern.compile("xmlns\\(\\s*([^,=()\\s]*)\\s*[,=]\\s*([^)\\s]+)\\s*\\)");

  /**
   * The bindings of a WFS {@code NAMESPACES} value: {@code xmlns(p,uri)} in WFS 2.0 and {@code
   * xmlns(p=uri)} in WFS 1.1, comma separated.
   */
  public static Map<String, String> namespaces(String value) {
    Map<String, String> bindings = new LinkedHashMap<>();
    if (value != null) {
      Matcher matcher = XMLNS.matcher(value);
      while (matcher.find()) {
        bindings.put(matcher.group(1), matcher.group(2));
      }
    }
    return bindings;
  }

  /** The upper-cased names among {@code names} that are filter keys. */
  public static Set<String> filterKeys(Collection<String> names) {
    Set<String> keys = new LinkedHashSet<>();
    for (String name : names) {
      if (name != null && FILTER_KEYS.contains(name.trim().toUpperCase(Locale.ROOT))) {
        keys.add(name.trim().toUpperCase(Locale.ROOT));
      }
    }
    return keys;
  }

  private static Operation operation(String request) {
    if (request == null || request.isBlank()) {
      return Operation.OTHER;
    }
    return switch (request.trim().toLowerCase(Locale.ROOT)) {
      case "getmap" -> Operation.GET_MAP;
      case "getfeatureinfo" -> Operation.GET_FEATURE_INFO;
      case "describelayer" -> Operation.DESCRIBE_LAYER;
      case "getlegendgraphic" -> Operation.GET_LEGEND_GRAPHIC;
      case "getcapabilities" -> Operation.GET_CAPABILITIES;
      case "getfeature" -> Operation.GET_FEATURE;
      case "getpropertyvalue" -> Operation.GET_PROPERTY_VALUE;
      case "describefeaturetype" -> Operation.DESCRIBE_FEATURE_TYPE;
      case "gettile" -> Operation.GET_TILE;
      case "transaction" -> Operation.TRANSACTION;
      default -> Operation.OTHER;
    };
  }

  private static Set<String> values(Map<String, String> parameters, String name) {
    Set<String> values = new LinkedHashSet<>();
    if (parameters == null) {
      return values;
    }
    for (Map.Entry<String, String> entry : parameters.entrySet()) {
      if (entry.getKey() != null && name.equalsIgnoreCase(entry.getKey())) {
        values.addAll(split(entry.getValue(), ","));
      }
    }
    return values;
  }

  private static String first(Map<String, String> parameters, String name) {
    if (parameters == null) {
      return null;
    }
    for (Map.Entry<String, String> entry : parameters.entrySet()) {
      if (entry.getKey() != null && name.equalsIgnoreCase(entry.getKey())) {
        return entry.getValue();
      }
    }
    return null;
  }

  private static Set<String> split(String raw, String pattern) {
    Set<String> values = new LinkedHashSet<>();
    if (raw == null || raw.isBlank()) {
      return values;
    }
    Arrays.stream(raw.split(pattern))
        .map(String::trim)
        .filter(part -> !part.isEmpty())
        .forEach(values::add);
    return values;
  }

  /**
   * Reads the operation and every type a body touches: {@code typeName(s)} attributes, {@code
   * TypeName} elements, every feature under {@code Insert} and the feature of {@code Replace}. A
   * DOCTYPE, a stored query, and a Transaction child other than Insert, Update, Delete or Replace
   * reject the body, because the types they reach cannot be checked.
   */
  private static XmlBody readBody(String body) throws XMLStreamException {
    XMLInputFactory factory = XMLInputFactory.newFactory();
    factory.setProperty(XMLInputFactory.SUPPORT_DTD, false);
    factory.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES, false);
    XMLStreamReader reader = factory.createXMLStreamReader(new StringReader(body));
    try {
      String root = null;
      Set<String> typeNames = new LinkedHashSet<>();
      Map<String, String> namespaces = new LinkedHashMap<>();
      boolean filter = false;
      boolean rejected = false;
      Deque<String> path = new ArrayDeque<>();
      while (reader.hasNext()) {
        int event = reader.next();
        if (event == XMLStreamConstants.DTD) {
          rejected = true;
        } else if (event == XMLStreamConstants.END_ELEMENT) {
          path.pop();
        } else if (event == XMLStreamConstants.START_ELEMENT) {
          String local = reader.getLocalName();
          String parent = path.peek();
          if (root == null) {
            root = local;
          } else if ("Transaction".equals(root)
              && path.size() == 1
              && !TRANSACTION_ACTIONS.contains(local)) {
            rejected = true;
          }
          collectTypeAttributes(reader, typeNames, namespaces);
          if ("StoredQuery".equals(local)) {
            rejected = true;
          }
          if ("Filter".equals(local)) {
            filter = true;
          }
          if ("Insert".equals(parent) || ("Replace".equals(parent) && !"Filter".equals(local))) {
            typeNames.add(qualified(reader));
            bind(namespaces, reader.getPrefix(), reader.getNamespaceURI());
          }
          if ("TypeName".equals(local)) {
            Set<String> named = split(reader.getElementText(), "[,\\s]+");
            named.forEach(name -> bind(namespaces, reader, name));
            typeNames.addAll(named);
          } else {
            path.push(local);
          }
        }
      }
      return new XmlBody(operation(root), typeNames, filter, rejected, namespaces);
    } finally {
      reader.close();
    }
  }

  private static void collectTypeAttributes(
      XMLStreamReader reader, Set<String> typeNames, Map<String, String> namespaces) {
    for (int i = 0; i < reader.getAttributeCount(); i++) {
      String name = reader.getAttributeLocalName(i);
      if ("typeName".equalsIgnoreCase(name) || "typeNames".equalsIgnoreCase(name)) {
        Set<String> named = split(reader.getAttributeValue(i), "[,\\s]+");
        named.forEach(type -> bind(namespaces, reader, type));
        typeNames.addAll(named);
      }
    }
  }

  /** Records the in-scope binding of the prefix of a type name given as text. */
  private static void bind(Map<String, String> namespaces, XMLStreamReader reader, String type) {
    int colon = type.indexOf(':');
    String prefix = colon < 0 ? "" : type.substring(0, colon);
    bind(namespaces, prefix, reader.getNamespaceContext().getNamespaceURI(prefix));
  }

  /**
   * An OGC schema namespace is the WFS, FES or GML default of the request, never a feature type's,
   * so a type name under it is read as unbound.
   */
  private static void bind(Map<String, String> namespaces, String prefix, String uri) {
    if (uri == null || uri.isEmpty() || uri.startsWith("http://www.opengis.net/")) {
      return;
    }
    String previous = namespaces.putIfAbsent(prefix == null ? "" : prefix, uri);
    if (previous != null && !previous.equals(uri)) {
      // Two bindings of one prefix cannot both be the declared one.
      namespaces.put(prefix == null ? "" : prefix, "");
    }
  }

  private static String qualified(XMLStreamReader reader) {
    String prefix = reader.getPrefix();
    if (prefix == null || prefix.isBlank()) {
      return reader.getLocalName();
    }
    return prefix + ":" + reader.getLocalName();
  }

  private record XmlBody(
      Operation operation,
      Set<String> typeNames,
      boolean filter,
      boolean rejected,
      Map<String, String> namespaces) {}
}
