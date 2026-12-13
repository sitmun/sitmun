package org.sitmun.infrastructure.persistence.liquibase;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

class TaskParameterDeclarationsTest {

  private static final int LOCATOR = 4;
  private static final int QUERY = 5;

  @Test
  @DisplayName("A locator gains request rows for text and each filter requestParam")
  void locatorGainsRequestRows() {
    String stored =
        """
        {"parameters":[{"variable":"resultsPath","type":"I","value":"/features"},
         {"variable":"municipalityCodeFilters","value":"[{\\"requestParam\\":\\"municipi\\"},{\\"requestParam\\":\\"\\"}]"}]}
        """;

    String declared = TaskParameterDeclarations.declare(LOCATOR, stored);

    assertThat(declared)
        .contains("\"variable\":\"resultsPath\"")
        .contains("{\"variable\":\"text\",\"type\":\"request\"}")
        .contains("{\"variable\":\"municipi\",\"type\":\"request\"}");
    assertThat(TaskParameterDeclarations.declare(LOCATOR, declared)).isNull();
  }

  @Test
  @DisplayName("A locator that already declares text keeps its row")
  void locatorKeepsDeclaredText() {
    String stored =
        "{\"parameters\":[{\"variable\":\"text\",\"type\":\"request\",\"label\":\"Q\"}]}";

    assertThat(TaskParameterDeclarations.declare(LOCATOR, stored)).isNull();
  }

  @Test
  @DisplayName("A proxied API task gains a template row for each undeclared URL slot")
  void apiTaskGainsSlotRows() {
    String stored =
        """
        {"command":"https://api.example/{zone}/{codigo}?u=#{USER_ID}","scope":"web-api-query",
         "parameters":[{"variable":"codigo","type":"template"}]}
        """;

    String declared = TaskParameterDeclarations.declare(QUERY, stored);

    assertThat(declared)
        .contains("{\"variable\":\"zone\",\"type\":\"template\"}")
        .doesNotContain("USER_ID\",\"type\"");
    assertThat(TaskParameterDeclarations.declare(QUERY, declared)).isNull();
  }

  @Test
  @DisplayName("Other tasks and unreadable parameters are left as they are")
  void otherTasksUnchanged() {
    assertThat(
            TaskParameterDeclarations.declare(
                QUERY, "{\"command\":\"select ${a}\",\"scope\":\"sql-query\"}"))
        .isNull();
    assertThat(
            TaskParameterDeclarations.declare(
                QUERY, "{\"command\":\"https://x/{a}\",\"scope\":\"web-api-query-no-proxy\"}"))
        .isNull();
    assertThat(TaskParameterDeclarations.declare(LOCATOR, "not json")).isNull();
    assertThat(TaskParameterDeclarations.declare(LOCATOR, "{\"parameters\":\"x\"}")).isNull();
  }

  /** The changeset ran on the test fixtures after their seed. */
  @SpringBootTest
  static class AfterMigration {

    @Autowired private JdbcTemplate jdbcTemplate;

    @Test
    @DisplayName("The fixture locator declares text after the migration")
    void fixtureLocatorDeclaresText() {
      String params =
          jdbcTemplate.queryForObject(
              "SELECT tas_params FROM stm_task WHERE tas_id = 10041", String.class);

      assertThat(params).contains("{\"variable\":\"text\",\"type\":\"request\"}");
    }
  }
}
