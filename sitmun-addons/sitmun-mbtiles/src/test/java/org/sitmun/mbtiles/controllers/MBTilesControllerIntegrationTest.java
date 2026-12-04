package org.sitmun.mbtiles.controllers;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultHandlers.print;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import javax.imageio.ImageIO;
import lombok.extern.slf4j.Slf4j;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.mbtiles.dto.BoundingBoxDto;
import org.sitmun.mbtiles.dto.MapServiceDto;
import org.sitmun.mbtiles.dto.TileRequestDto;
import org.springframework.batch.core.BatchStatus;
import org.springframework.batch.core.job.JobExecution;
import org.springframework.batch.core.launch.JobOperator;
import org.springframework.batch.core.repository.JobRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@DisplayName("MBTiles Controller Integration Tests")
@Slf4j
class MBTilesControllerIntegrationTest {

  @Autowired private MockMvc mockMvc;

  @Autowired private ObjectMapper objectMapper;

  @Autowired private JobRepository jobRepository;

  @Autowired private JobOperator jobOperator;

  /**
   * Each tile is delayed so a job of a dozen tiles stays {@code STARTED} for longer than the
   * Awaitility poll interval; the stop tests need to observe that state.
   */
  private static final long TILE_DELAY_MS = 100;

  private static HttpServer wmts;

  @BeforeAll
  static void startWmts() throws IOException {
    byte[] capabilities;
    try (InputStream in =
        MBTilesControllerIntegrationTest.class.getResourceAsStream(
            "/wmts/geoserver-epsg3857-with-limits.xml")) {
      capabilities = in.readAllBytes();
    }
    byte[] tile = blankPng();
    wmts = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    wmts.createContext(
        "/wmts",
        exchange -> {
          String query = exchange.getRequestURI().getQuery();
          if (query != null && query.contains("REQUEST=GetCapabilities")) {
            respond(exchange, "application/xml", capabilities);
          } else if (query != null && query.contains("REQUEST=GetTile")) {
            try {
              Thread.sleep(TILE_DELAY_MS);
            } catch (InterruptedException e) {
              Thread.currentThread().interrupt();
            }
            respond(exchange, "image/png", tile);
          } else {
            exchange.sendResponseHeaders(400, -1);
            exchange.close();
          }
        });
    wmts.start();
  }

  @AfterAll
  static void stopWmts() {
    wmts.stop(0);
  }

  private static byte[] blankPng() throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(new BufferedImage(256, 256, BufferedImage.TYPE_INT_ARGB), "png", out);
    return out.toByteArray();
  }

  private static void respond(HttpExchange exchange, String contentType, byte[] body)
      throws IOException {
    exchange.getResponseHeaders().set("Content-Type", contentType);
    exchange.sendResponseHeaders(200, body.length);
    try (OutputStream out = exchange.getResponseBody()) {
      out.write(body);
    }
  }

  @Test
  @DisplayName("Should start MBTiles job with valid request")
  void startMBTilesJobWithValidRequest() throws Exception {
    // Given
    TileRequestDto tileRequest = createTileRequest();

    // When - Start the job via HTTP request (this should now be asynchronous)
    String jobIdResponse =
        mockMvc
            .perform(
                post("/mbtiles")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(tileRequest)))
            .andExpect(status().isOk())
            .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_PLAIN))
            .andReturn()
            .getResponse()
            .getContentAsString();

    long jobId = Long.parseLong(jobIdResponse);

    // Then - Verify the job was created in Spring Batch
    final JobExecution jobExecution = jobRepository.getJobExecution(jobId);
    assertNotNull(jobExecution, "Job should be created in Spring Batch");
    assertEquals(
        "mbtilesJob",
        jobExecution.getJobInstance().getJobName(),
        "Job name should be 'mbtilesJob'");

    stopExecution(jobId);
  }

  @Test
  @DisplayName("Should get job status with valid job ID")
  void getJobStatusWithValidJobId() throws Exception {
    // Given - First create a job
    TileRequestDto tileRequest = createTileRequest();

    // Create the job and get the job ID
    String jobIdResponse =
        mockMvc
            .perform(
                post("/mbtiles")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(tileRequest)))
            .andExpect(status().isOk())
            .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_PLAIN))
            .andReturn()
            .getResponse()
            .getContentAsString();

    Long jobId = Long.parseLong(jobIdResponse);

    // When & Then - Now get the status of the created job
    mockMvc
        .perform(get("/mbtiles/{jobId}", jobId))
        .andExpect(status().isOk())
        .andExpect(content().contentType(MediaType.APPLICATION_JSON_VALUE));

    stopExecution(jobId);
  }

  @Test
  @DisplayName("Should get MBTiles file with valid job ID")
  void getMBTilesFileWithValidJobId() throws Exception {
    // Given - First create a job
    TileRequestDto tileRequest = createTileRequest();

    // Create the job and get the job ID
    String jobIdResponse =
        mockMvc
            .perform(
                post("/mbtiles")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(tileRequest)))
            .andExpect(status().isOk())
            .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_PLAIN))
            .andReturn()
            .getResponse()
            .getContentAsString();

    long jobId = Long.parseLong(jobIdResponse);
    awaitCompleted(jobId);

    // Job completed, the file should be available
    mockMvc
        .perform(get("/mbtiles/{jobId}/file", jobId))
        .andExpect(status().isOk())
        .andExpect(content().contentType(MediaType.APPLICATION_OCTET_STREAM_VALUE));
  }

  @Test
  @DisplayName("Should estimate MBTiles size with valid request")
  void estimateMBTilesSizeWithValidRequest() throws Exception {
    // Given
    TileRequestDto tileRequest = createTileRequest();

    // When & Then
    mockMvc
        .perform(
            post("/mbtiles/estimate")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(tileRequest)))
        .andDo(print())
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.tileCount").value(12))
        .andExpect(content().contentType(MediaType.APPLICATION_JSON_VALUE));
  }

  @Test
  @DisplayName("Should handle invalid job ID for status")
  void handleInvalidJobIdForStatus() throws Exception {
    // Given
    Long invalidJobId = 999999L;

    // When & Then
    mockMvc.perform(get("/mbtiles/{jobId}", invalidJobId)).andExpect(status().isNotFound());
  }

  @Test
  @DisplayName("Should handle invalid job ID for file download")
  void handleInvalidJobIdForFileDownload() throws Exception {
    // Given
    Long invalidJobId = 999999L;

    // When & Then
    mockMvc.perform(get("/mbtiles/{jobId}/file", invalidJobId)).andExpect(status().isNotFound());
  }

  @Test
  @DisplayName("Should demonstrate complete MBTiles workflow - create, status, download")
  void demonstrateCompleteMBTilesWorkflow() throws Exception {
    // Given - Create a job
    TileRequestDto tileRequest = createTileRequest();

    // Step 1: Create the job
    String jobIdResponse =
        mockMvc
            .perform(
                post("/mbtiles")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(tileRequest)))
            .andExpect(status().isOk())
            .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_PLAIN_VALUE))
            .andReturn()
            .getResponse()
            .getContentAsString();

    long jobId = Long.parseLong(jobIdResponse);

    // Step 2: Check job status (should be available immediately after creation)
    awaitStarted(jobId);
    mockMvc
        .perform(get("/mbtiles/{jobId}", jobId))
        .andExpect(status().isOk())
        .andExpect(content().contentType(MediaType.APPLICATION_JSON_VALUE));

    // Step 3: Wait for job completion
    awaitCompleted(jobId);

    mockMvc
        .perform(get("/mbtiles/{jobId}/file", jobId))
        .andExpect(status().isOk())
        .andExpect(content().contentType(MediaType.APPLICATION_OCTET_STREAM_VALUE));
  }

  private TileRequestDto createTileRequest() {
    MapServiceDto mapService =
        MapServiceDto.builder()
            .url("http://127.0.0.1:" + wmts.getAddress().getPort() + "/wmts")
            .layers(List.of("base_referencia:base_referencia"))
            .type("WMTS")
            .build();

    BoundingBoxDto boundingBox =
        BoundingBoxDto.builder()
            .minX(-33.03050653847904)
            .minY(24.414264413170205)
            .maxX(7.484046934682446)
            .maxY(45.670757480670375)
            .srs("EPSG:4326")
            .build();

    return TileRequestDto.builder()
        .mapServices(List.of(mapService))
        .bbox(boundingBox)
        .minZoom(2)
        .maxZoom(4)
        .build();
  }

  private void awaitCondition(long jobId, Function<BatchStatus, Boolean> condition) {
    Awaitility.await()
        .atMost(10, TimeUnit.SECONDS)
        .pollInterval(500, TimeUnit.MILLISECONDS)
        .until(
            () -> {
              final JobExecution jobExecution = jobRepository.getJobExecution(jobId);
              assertNotNull(jobExecution, "Job should be created in Spring Batch");
              return condition.apply(jobExecution.getStatus());
            });
  }

  private void awaitStarted(long jobId) {
    awaitCondition(jobId, status -> status == BatchStatus.STARTED);
  }

  private void awaitCompleted(long jobId) {
    awaitCondition(jobId, status -> status == BatchStatus.COMPLETED);
  }

  /**
   * Every execution gets ID 1 in the job repository, so a job still {@code STOPPING} when the test
   * returns would interrupt the next test's job.
   */
  private void awaitEnded(long jobId) {
    awaitCondition(
        jobId,
        status ->
            status == BatchStatus.STOPPED
                || status == BatchStatus.COMPLETED
                || status == BatchStatus.FAILED);
  }

  private void stopExecution(Long jobId) {
    try {
      awaitStarted(jobId);
      log.info("Attempting to stop job {}", jobId);
      JobExecution jobExecution = jobRepository.getJobExecution(jobId);
      assertNotNull(jobExecution, "Job should be created in Spring Batch");
      assertTrue(jobOperator.stop(jobExecution));
      awaitEnded(jobId);
    } catch (Exception e) {
      log.error("Error stopping job {}: {}", jobId, e.getMessage());
      fail("Failed to stop job " + jobId + ": " + e.getMessage());
    }
  }
}
