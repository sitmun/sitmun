package org.sitmun.test;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/**
 * The schema a SITMUN UI control has after every upgrade: its file in the newest release folder
 * {@code db/changelog/releases/<version>/task-ui/} that has one.
 */
public final class TaskUiSchemaFiles {

  private static final String RELEASES = "/db/changelog/releases";
  private static final ObjectMapper MAPPER = new ObjectMapper();

  private TaskUiSchemaFiles() {}

  /** Release folders that ship schemas, newest first. */
  public static List<Path> releases() {
    URL url = TaskUiSchemaFiles.class.getResource(RELEASES);
    try (Stream<Path> folders = Files.list(Path.of(url.toURI()))) {
      return folders
          .filter(folder -> Files.isDirectory(folder.resolve("task-ui")))
          .sorted(Comparator.comparing(TaskUiSchemaFiles::version).reversed())
          .toList();
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    } catch (URISyntaxException e) {
      throw new IllegalStateException(e);
    }
  }

  /** The {@code task-ui} folder of one release. */
  public static Path folder(String release) {
    return releases().stream()
        .filter(folder -> folder.getFileName().toString().equals(release))
        .findFirst()
        .orElseThrow(() -> new IllegalArgumentException("no schemas in release " + release))
        .resolve("task-ui");
  }

  /** The newest schema file of the control. */
  public static Path path(String control) {
    return releases().stream()
        .map(folder -> folder.resolve("task-ui").resolve(control + ".schema.json"))
        .filter(Files::exists)
        .findFirst()
        .orElseThrow(() -> new IllegalArgumentException("no schema file for " + control));
  }

  /** The newest schema of the control, parsed. */
  public static Map<String, Object> read(String control) {
    try (InputStream in = Files.newInputStream(path(control))) {
      return MAPPER.readValue(in, new TypeReference<>() {});
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  private static String version(Path folder) {
    String[] parts = folder.getFileName().toString().split("\\.");
    StringBuilder key = new StringBuilder();
    for (String part : parts) {
      key.append(String.format("%05d", Integer.parseInt(part)));
    }
    return key.toString();
  }
}
