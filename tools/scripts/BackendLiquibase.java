import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import liquibase.Contexts;
import liquibase.Liquibase;
import liquibase.database.Database;
import liquibase.database.DatabaseFactory;
import liquibase.database.jvm.JdbcConnection;
import liquibase.resource.DirectoryResourceAccessor;

/**
 * Runs update or validate on a changelog with the backend's own Liquibase and classes, as the
 * backend does at start. Run as a single-file program on the backend jar's classpath, so the
 * changelog's Java custom changes load. Arguments: update or validate, JDBC url, user, password,
 * changelog directory, changelog file, then name=value changelog parameters.
 */
public class BackendLiquibase {
  public static void main(String[] args) throws Exception {
    try (Connection connection = DriverManager.getConnection(args[1], args[2], args[3])) {
      Database database =
          DatabaseFactory.getInstance()
              .findCorrectDatabaseImplementation(new JdbcConnection(connection));
      try (Liquibase liquibase =
          new Liquibase(args[5], new DirectoryResourceAccessor(Path.of(args[4])), database)) {
        for (int i = 6; i < args.length; i++) {
          String[] pair = args[i].split("=", 2);
          liquibase.setChangeLogParameter(pair[0], pair[1]);
        }
        switch (args[0]) {
          case "update" -> liquibase.update(new Contexts());
          case "validate" -> liquibase.validate();
          default -> throw new IllegalArgumentException("update or validate, not " + args[0]);
        }
      }
    }
  }
}
