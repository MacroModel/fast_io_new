import java.nio.channels.FileChannel;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;

/** A virtual thread transfers each regular file using FileChannel's native kernel copy operation. */
public class Copy {
    static void batch(Path directory, int lanes, ExecutorService pool) throws Exception {
        var work = new ArrayList<Future<Void>>();
        for (int i = 0; i < lanes; ++i) {
            final int lane = i;
            work.add(pool.submit(() -> {
                try (var source = FileChannel.open(directory.resolve("in-" + lane));
                     var sink = FileChannel.open(directory.resolve("out-" + lane), StandardOpenOption.WRITE)) {
                    long offset = 0;
                    for (;;) {
                        long n = source.transferTo(offset, Integer.MAX_VALUE, sink);
                        if (n == 0) break;
                        offset += n;
                    }
                }
                return null;
            }));
        }
        for (var job : work) job.get();
    }

    /** Warm the runtime once, then time the requested number of complete batches. */
    public static void main(String[] args) throws Exception {
        var directory = Path.of(args[0]);
        int lanes = Integer.parseInt(args[1]), iterations = Integer.parseInt(args[2]);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            batch(directory, lanes, pool);
            long start = System.nanoTime();
            for (int i = 0; i < iterations; ++i) batch(directory, lanes, pool);
            System.out.println((System.nanoTime() - start) / 1e9);
        }
    }
}
