package org.sitmun.domain.task.ui;

import java.util.List;
import java.util.stream.Stream;

/**
 * UI controls whose schema ships in {@code task-ui/<control>.schema.json} and a 1.3.1 changeset.
 */
final class ShippedTaskUiSchemas {

  static final String PRINT_MAP = "sitna.printMap";

  /** Controls whose only SITNA option is {@code ControlOptions.div}. */
  static final List<String> DIV_ONLY =
      List.of(
          "sitna.basemapSelector",
          "sitna.fullScreen",
          "sitna.legend",
          "sitna.navBar",
          "sitna.scale",
          "sitna.scaleBar",
          "sitna.scaleSelector",
          "sitna.share",
          "sitna.workLayerManager");

  /** Controls whose options beyond {@code div} are booleans, numbers or element ids. */
  static final List<String> BOOLEAN_NUMBER =
      List.of(
          "sitna.coordinates",
          "sitna.layerCatalog",
          "sitna.download",
          "sitna.geolocation",
          "sitna.offlineMapMaker");

  /** Controls with an elevation option, {@code false}, {@code true} or {@code ElevationOptions}. */
  static final List<String> ELEVATION =
      List.of("sitna.measure", "sitna.drawMeasureModify", "sitna.WFSEdit");

  /** Controls whose options refer to SITMUN services. */
  static final List<String> SERVICE_REFERENCES = List.of("sitna.dataLoader");

  /** Feature info controls: highlights, sharing, elevation and, for multiFeatureInfo, modes. */
  static final List<String> FEATURE_INFO = List.of("sitna.featureInfo", "sitna.multiFeatureInfo");

  /**
   * Controls with keys of the viewer's {@code controlDefaults} that are not task options: the view
   * element of both. threed declares the layer of its 3D basemap, its terrains and its scenes.
   */
  static final List<String> VIEWER_ONLY = List.of("sitna.threed", "sitna.WFSQuery");

  /** The overview map, which names its layer, and Street View, with its Google Maps key. */
  static final List<String> OVERVIEW_STREETVIEW = List.of("sitna.overviewMap", "sitna.streetView");

  /**
   * Controls whose first changeset wrote an earlier schema; later changesets write the shipped file
   * where an earlier text is still stored ({@code TaskUiSchemaChangelogTest.upgrades}).
   */
  static final List<String> UPGRADED =
      List.of(
          "sitna.dataLoader",
          "sitna.threed",
          "sitna.measure",
          "sitna.drawMeasureModify",
          "sitna.WFSEdit",
          "sitna.featureInfo",
          "sitna.multiFeatureInfo",
          "sitna.WFSQuery");

  private ShippedTaskUiSchemas() {}

  static Stream<String> divOnly() {
    return DIV_ONLY.stream();
  }

  static Stream<String> all() {
    return Stream.of(
            Stream.of(PRINT_MAP),
            DIV_ONLY.stream(),
            BOOLEAN_NUMBER.stream(),
            ELEVATION.stream(),
            SERVICE_REFERENCES.stream(),
            FEATURE_INFO.stream(),
            VIEWER_ONLY.stream(),
            OVERVIEW_STREETVIEW.stream())
        .flatMap(s -> s);
  }
}
