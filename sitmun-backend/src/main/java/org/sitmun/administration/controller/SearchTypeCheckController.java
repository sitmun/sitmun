package org.sitmun.administration.controller;

import org.sitmun.administration.service.search.SearchTypeCheckService;
import org.springframework.data.rest.webmvc.BasePathAwareController;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseBody;

/** Checks search types for the admin: whether the viewer gets each one, and why not. Read-only. */
@BasePathAwareController
public class SearchTypeCheckController {

  private final SearchTypeCheckService service;

  public SearchTypeCheckController(SearchTypeCheckService service) {
    this.service = service;
  }

  @PostMapping("/search-types/check")
  @ResponseBody
  public ResponseEntity<SearchTypeCheckService.Report> check(
      @RequestBody SearchTypeCheckService.Request request, Authentication authentication) {
    return ResponseEntity.ok(service.check(request, authentication.getName()));
  }
}
