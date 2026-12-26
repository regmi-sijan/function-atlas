import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** Checks the results and says where to find the report page. */
public class ReportServer {
  private final Path folder;
  private final List<String> problems = new ArrayList<>();

  public ReportServer(Path folder) {
    this.folder = folder;
  }

  /** Notes a problem if a result file is missing. */
  private void check(String name) {
    if (!Files.exists(folder.resolve(name))) {
      problems.add("Missing " + name);
    }
  }

  /** Counts the events in the CSV file, leaving out the header. */
  private int countEvents() throws IOException {
    List<String> lines = Files.readAllLines(folder.resolve("masses.csv"));
    return Math.max(0, lines.size() - 1);
  }

  void report() throws IOException {
    for (String name : new String[] {"masses.csv", "fit.png"}) {
      check(name);
    }
    for (String problem : problems) {
      System.out.println(problem);
    }
    if (problems.isEmpty()) {
      System.out.println(countEvents() + " events. Open report/index.html to see them.");
    }
  }

  public static void main(String[] args) throws IOException {
    ReportServer server = new ReportServer(Path.of(args.length > 0 ? args[0] : "output"));
    server.report();
  }
}
