package org.sitmun.proxy.middleware.controllers;

import static org.sitmun.proxy.middleware.dto.ProxyProblemResponses.invalidAuthorizationHeader;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Locale;
import java.util.Set;
import org.sitmun.proxy.middleware.controllers.AuthorizationBearerParser.AuthorizationToken;
import org.sitmun.proxy.middleware.service.RequestConfigurationService;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/proxy")
public class ProxyMiddlewareController {

  private final RequestConfigurationService requestConfigurationService;

  public ProxyMiddlewareController(RequestConfigurationService requestConfigurationService) {
    this.requestConfigurationService = requestConfigurationService;
  }

  @GetMapping("/{appId}/{terId}/{type}/{typeId}")
  public ResponseEntity<?> getService(
      @PathVariable Integer appId,
      @PathVariable Integer terId,
      @PathVariable String type,
      @PathVariable Integer typeId,
      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
      @RequestParam(required = false) MultiValueMap<String, String> params,
      HttpServletRequest request) {
    AuthorizationToken authorizationToken = AuthorizationBearerParser.parse(authorization, false);
    if (!authorizationToken.valid()) {
      return invalidAuthorizationHeader();
    }
    String url = request.getRequestURL().toString();
    return requestConfigurationService.doRequest(
        appId, terId, type, typeId, authorizationToken.token(), params, url, null);
  }

  /** The largest form body read; Tomcat drops the keys of a larger one without an error. */
  static final int MAX_FORM_BYTES = 1 << 20;

  private static final Set<String> OGC_TYPES = Set.of("WMS", "WFS", "WMTS");

  /**
   * An XML body goes to an OGC service. A form body is KVP: its keys, merged with the query, are
   * checked as a GET's are, on an OGC route only. A JSON body is read only by an API task, which
   * checks its keys against the task's declared body parameters. Any other pairing answers 415.
   */
  @PostMapping(
      value = "/{appId}/{terId}/{type}/{typeId}",
      consumes = {
        MediaType.APPLICATION_XML_VALUE,
        MediaType.TEXT_XML_VALUE,
        MediaType.APPLICATION_JSON_VALUE,
        MediaType.APPLICATION_FORM_URLENCODED_VALUE
      })
  public ResponseEntity<?> postService(
      @PathVariable Integer appId,
      @PathVariable Integer terId,
      @PathVariable String type,
      @PathVariable Integer typeId,
      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
      @RequestParam(required = false) MultiValueMap<String, String> params,
      HttpServletRequest request,
      @RequestBody(required = false) String body) {
    if (isJson(request.getContentType()) && !"API".equalsIgnoreCase(type)) {
      return ResponseEntity.status(HttpStatus.UNSUPPORTED_MEDIA_TYPE).build();
    }
    if (isForm(request.getContentType())) {
      return forward(appId, terId, type, typeId, null, authorization, params, request, body);
    }
    AuthorizationToken authorizationToken = AuthorizationBearerParser.parse(authorization, false);
    if (!authorizationToken.valid()) {
      return invalidAuthorizationHeader();
    }
    String url = request.getRequestURL().toString();
    return requestConfigurationService.doRequest(
        appId, terId, type, typeId, authorizationToken.token(), params, url, body);
  }

  @GetMapping("/{appId}/{terId}/{type}/{typeId}/{cartographyId}")
  public ResponseEntity<?> getCartography(
      @PathVariable Integer appId,
      @PathVariable Integer terId,
      @PathVariable String type,
      @PathVariable Integer typeId,
      @PathVariable Integer cartographyId,
      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
      @RequestParam(required = false) MultiValueMap<String, String> params,
      HttpServletRequest request) {
    return forward(appId, terId, type, typeId, cartographyId, authorization, params, request, null);
  }

  @PostMapping(
      value = "/{appId}/{terId}/{type}/{typeId}/{cartographyId}",
      consumes = {
        MediaType.APPLICATION_XML_VALUE,
        MediaType.TEXT_XML_VALUE,
        MediaType.APPLICATION_FORM_URLENCODED_VALUE
      })
  public ResponseEntity<?> postCartography(
      @PathVariable Integer appId,
      @PathVariable Integer terId,
      @PathVariable String type,
      @PathVariable Integer typeId,
      @PathVariable Integer cartographyId,
      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
      @RequestParam(required = false) MultiValueMap<String, String> params,
      HttpServletRequest request,
      @RequestBody(required = false) String body) {
    return forward(appId, terId, type, typeId, cartographyId, authorization, params, request, body);
  }

  private ResponseEntity<?> forward(
      Integer appId,
      Integer terId,
      String type,
      Integer typeId,
      Integer cartographyId,
      String authorization,
      MultiValueMap<String, String> params,
      HttpServletRequest request,
      String body) {
    if (isForm(request.getContentType())) {
      if (!OGC_TYPES.contains(type.toUpperCase(Locale.ROOT))) {
        return ResponseEntity.status(HttpStatus.UNSUPPORTED_MEDIA_TYPE).build();
      }
      if (request.getContentLengthLong() > MAX_FORM_BYTES
          || body != null && body.length() > MAX_FORM_BYTES) {
        return ResponseEntity.status(HttpStatus.CONTENT_TOO_LARGE).build();
      }
    }
    AuthorizationToken authorizationToken = AuthorizationBearerParser.parse(authorization, false);
    if (!authorizationToken.valid()) {
      return invalidAuthorizationHeader();
    }
    if (isForm(request.getContentType())) {
      return requestConfigurationService.doFormRequest(
          appId,
          terId,
          type,
          typeId,
          cartographyId,
          authorizationToken.token(),
          params,
          request.getRequestURL().toString());
    }
    return requestConfigurationService.doRequest(
        appId,
        terId,
        type,
        typeId,
        cartographyId,
        authorizationToken.token(),
        params,
        request.getRequestURL().toString(),
        body);
  }

  private static boolean isJson(String contentType) {
    return contentType != null
        && MediaType.APPLICATION_JSON.includes(MediaType.parseMediaType(contentType));
  }

  private static boolean isForm(String contentType) {
    return contentType != null
        && MediaType.APPLICATION_FORM_URLENCODED.includes(MediaType.parseMediaType(contentType));
  }
}
