package org.sitmun.proxy.middleware.dto;

import org.sitmun.proxy.middleware.decorator.Context;

public class PayloadDto implements Context {

  @Override
  public String describe() {
    return "PayloadDto{}";
  }
}
