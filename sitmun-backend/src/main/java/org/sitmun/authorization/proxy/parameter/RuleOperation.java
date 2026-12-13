package org.sitmun.authorization.proxy.parameter;

/** What a row applies to: an OGC operation, or a task's parameters. */
public enum RuleOperation {
  GET_CAPABILITIES("GetCapabilities"),
  GET_MAP("GetMap"),
  GET_FEATURE_INFO("GetFeatureInfo"),
  GET_LEGEND_GRAPHIC("GetLegendGraphic"),
  DESCRIBE_LAYER("DescribeLayer"),
  GET_TILE("GetTile"),
  GET_FEATURE("GetFeature"),
  GET_PROPERTY_VALUE("GetPropertyValue"),
  DESCRIBE_FEATURE_TYPE("DescribeFeatureType"),
  TRANSACTION("Transaction"),
  TASK(null);

  private final String requestName;

  RuleOperation(String requestName) {
    this.requestName = requestName;
  }

  /** The REQUEST value sent upstream; null for a task, which is no OGC request. */
  public String requestName() {
    return requestName;
  }
}
