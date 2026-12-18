package org.sitmun.authorization.client.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.client.dto.TaskDto;
import org.sitmun.authorization.client.service.support.BasicParameterValueConverter;
import org.sitmun.domain.application.Application;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.task.parameter.TaskParameterProcessor;
import org.sitmun.domain.task.type.TaskType;
import org.sitmun.domain.task.ui.TaskUI;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker;
import org.sitmun.infrastructure.variables.SystemVariableResolver;
import org.sitmun.test.TaskUiSchemaFiles;

@DisplayName("Basic task profile parameters")
class TaskBasicServiceTest {

  private static final String LOGO = "https://sitmun.org/logo.jpg";

  private final BasicParameterValueConverter converter = new BasicParameterValueConverter();
  private final TaskBasicService service =
      new TaskBasicService(
          new TaskParameterProcessor(mock(SystemVariableResolver.class)),
          converter,
          new TaskUiOptionsChecker());

  private static Map<String, Object> printMapSchema() throws IOException {
    return schema("sitna.printMap");
  }

  private static Map<String, Object> schema(String control) throws IOException {
    return TaskUiSchemaFiles.read(control);
  }

  private static Map<String, Object> row(String name, String type, Object value) {
    Map<String, Object> row = new HashMap<>();
    row.put("name", name);
    row.put("type", type);
    row.put("value", value);
    return row;
  }

  private static Task task(Map<String, Object> schema, List<Map<String, Object>> rows) {
    TaskUI ui = TaskUI.builder().id(20).name("sitna.printMap").build();
    ui.setSchema(schema);
    Map<String, Object> properties = new HashMap<>();
    properties.put("parameters", rows);
    return Task.builder()
        .id(20)
        .ui(ui)
        .type(TaskType.builder().id(1).build())
        .properties(properties)
        .build();
  }

  private Map<String, Object> parameters(Task task, String logo) {
    TaskDto dto = service.map(task, Application.builder().id(1).logo(logo).build(), null);
    return dto.getParameters();
  }

  @Test
  @DisplayName("Resolves application.logo to the application's logo")
  void resolvesApplicationLogo() throws IOException {
    Task task =
        task(
            printMapSchema(),
            List.of(
                row("logo", "sitmun", "{\"sitmunRef\":\"application.logo\"}"),
                row("legend", "object", "{\"orientation\":\"landscape\"}")));

    assertThat(parameters(task, LOGO))
        .isEqualTo(Map.of("logo", LOGO, "legend", Map.of("orientation", "landscape")));
  }

  @Test
  @DisplayName("Leaves out a reference the application cannot resolve")
  void dropsUnresolvedReference() throws IOException {
    Task task =
        task(
            printMapSchema(),
            List.of(
                row("logo", "sitmun", "{\"sitmunRef\":\"application.logo\"}"),
                row("div", "string", "print")));

    assertThat(parameters(task, null)).isEqualTo(Map.of("div", "print"));
  }

  @Test
  @DisplayName("Sends a null logo, so the viewer default logo is not printed")
  void sendsNullLogo() throws IOException {
    Map<String, Object> parameters =
        parameters(task(printMapSchema(), List.of(row("logo", "null", null))), LOGO);

    assertThat(parameters).containsEntry("logo", null).hasSize(1);
  }

  @Test
  @DisplayName("Drops undeclared and invalid rows")
  void dropsUndeclaredAndInvalidRows() throws IOException {
    Task task =
        task(
            printMapSchema(),
            List.of(
                row("div", "string", "print"),
                row("orientationDefault", "string", "landscape"),
                row("legend", "object", "{\"visible\":true}"),
                row("logo", "string", "file:///C:/logo.png")));

    assertThat(parameters(task, LOGO)).isEqualTo(Map.of("div", "print"));
  }

  @Test
  @DisplayName("A UI control without a schema keeps every row")
  void noSchemaPassesRowsThrough() {
    Task task =
        task(
            null,
            List.of(
                row("orientationDefault", "string", "landscape"),
                row("legend", "object", "{\"visible\":true}")));

    assertThat(parameters(task, LOGO))
        .isEqualTo(Map.of("orientationDefault", "landscape", "legend", Map.of("visible", true)));
  }

  private static ProfileReferences services(Integer... ids) {
    return new ProfileReferences(Set.of(ids), Set.of(), Set.of(), SearchTypeCheck.REFUSE_ALL);
  }

  private static ProfileReferences layers(Integer... ids) {
    return new ProfileReferences(Set.of(), Set.of(ids), Set.of(), SearchTypeCheck.REFUSE_ALL);
  }

  /** Layers the profile publishes; a search type on a layer in {@code refused} fails the check. */
  private static ProfileReferences layers(Set<Integer> published, Set<Integer> refused) {
    return new ProfileReferences(
        Set.of(),
        published,
        Set.of(),
        (layerId, type) ->
            refused.contains(layerId) ? Optional.of("refused by the proxy") : Optional.empty());
  }

  @Test
  @DisplayName(
      "Resolves a search type's layer, proxied or not, unless the proxy would refuse its requests")
  void resolvesSearchLayerUnlessTheProxyRefusesIt() throws IOException {
    String custom =
        "[{\"layer\":{\"sitmunRef\":\"layer\",\"id\":10},\"parserPattern\":\"^a\"},"
            + "{\"layer\":{\"sitmunRef\":\"layer\",\"id\":11},\"parserPattern\":\"^b\"}]";
    Task task =
        task(
            schema("sitna.search"),
            List.of(
                row("placeName", "object", "{\"layer\":{\"sitmunRef\":\"layer\",\"id\":10}}"),
                row("street", "object", "{\"layer\":{\"sitmunRef\":\"layer\",\"id\":11}}"),
                row("customSearchTypes", "array", custom)));
    Application application = Application.builder().id(1).build();

    assertThat(
            service
                .map(task, application, null, layers(Set.of(10, 11), Set.of(11)))
                .getParameters())
        .isEqualTo(
            Map.of(
                "placeName",
                Map.of("layer", "layer/10"),
                "customSearchTypes",
                List.of(Map.of("layer", "layer/10", "parserPattern", "^a"))));
  }

  @Test
  @DisplayName(
      "Resolves the 3D basemap to its profile id only when the profile publishes the layer")
  void resolvesThreedBaseLayer() throws IOException {
    Task task =
        task(
            schema("sitna.threed"),
            List.of(row("baseLayer", "sitmun", "{\"sitmunRef\":\"layer\",\"id\":10}")));
    Application application = Application.builder().id(1).build();

    assertThat(service.map(task, application, null, layers(10)).getParameters())
        .isEqualTo(Map.of("baseLayer", "layer/10"));
    assertThat(service.map(task, application, null, layers(11)).getParameters()).isNull();
    assertThat(service.map(task, application, null, services(10)).getParameters()).isNull();
  }

  @Test
  @DisplayName("The name in a layer reference is a label: the profile sends the id alone")
  void ignoresLayerReferenceName() throws IOException {
    Task task =
        task(
            schema("sitna.threed"),
            List.of(
                row(
                    "baseLayer",
                    "sitmun",
                    "{\"sitmunRef\":\"layer\",\"id\":10,\"name\":\"Renamed since\"}")));
    Application application = Application.builder().id(1).build();

    assertThat(service.map(task, application, null, layers(10)).getParameters())
        .isEqualTo(Map.of("baseLayer", "layer/10"));
  }

  @Test
  @DisplayName("Sends the 3D terrains and scenes as stored")
  void sendsThreedTerrainsAndScenes() throws IOException {
    Task task =
        task(
            schema("sitna.threed"),
            List.of(
                row(
                    "terrain",
                    "object",
                    "{\"url\":\"//example.org/terrain/\",\"attribution\":\"Example\"}"),
                row(
                    "terrainFallback",
                    "array",
                    "[{\"type\":\"QM\",\"url\":\"https://example.org/qm/\",\"noDataValue\":0}]"),
                row(
                    "scenes",
                    "array",
                    "[{\"title\":\"Buildings\",\"url\":\"https://example.org/b/tileset.json\","
                        + "\"height\":40}]")));
    Application application = Application.builder().id(1).build();

    assertThat(service.map(task, application, null, layers()).getParameters())
        .isEqualTo(
            Map.of(
                "terrain",
                Map.of("url", "//example.org/terrain/", "attribution", "Example"),
                "terrainFallback",
                List.of(Map.of("type", "QM", "url", "https://example.org/qm/", "noDataValue", 0)),
                "scenes",
                List.of(
                    Map.of(
                        "title",
                        "Buildings",
                        "url",
                        "https://example.org/b/tileset.json",
                        "height",
                        40))));
  }

  private static final String SUGGESTIONS =
      "[{\"group\":\"Nacional\",\"items\":["
          + "{\"name\":\"Mapa base\",\"url\":{\"sitmunRef\":\"service\",\"id\":7,\"name\":\"IGN\"}},"
          + "{\"name\":\"Ortofotos\",\"url\":{\"sitmunRef\":\"service\",\"id\":8}}]},"
          + "{\"items\":[{\"name\":\"Catastro\",\"url\":{\"sitmunRef\":\"service\",\"id\":9}}]}]";

  @Test
  @DisplayName("Resolves suggested services to profile ids and drops those not in the profile")
  void resolvesSuggestedServices() throws IOException {
    Task task =
        task(
            schema("sitna.dataLoader"),
            List.of(
                row("wmsSuggestions", "array", SUGGESTIONS),
                row("enableDragAndDrop", "boolean", "false")));
    Application application = Application.builder().id(1).build();

    assertThat(service.map(task, application, null, services(7, 9)).getParameters())
        .isEqualTo(
            Map.of(
                "enableDragAndDrop",
                false,
                "wmsSuggestions",
                List.of(
                    Map.of(
                        "group",
                        "Nacional",
                        "items",
                        List.of(Map.of("name", "Mapa base", "url", "service/7"))),
                    Map.of("items", List.of(Map.of("name", "Catastro", "url", "service/9"))))));
  }

  @Test
  @DisplayName("Drops every suggestion whose service is not in the profile")
  void dropsSuggestionsOutsideProfile() throws IOException {
    Task task =
        task(schema("sitna.dataLoader"), List.of(row("wmsSuggestions", "array", SUGGESTIONS)));
    Application application = Application.builder().id(1).build();

    Object suggestions =
        service.map(task, application, null, services()).getParameters().get("wmsSuggestions");
    assertThat(suggestions)
        .isEqualTo(
            List.of(Map.of("group", "Nacional", "items", List.of()), Map.of("items", List.of())));
  }
}
