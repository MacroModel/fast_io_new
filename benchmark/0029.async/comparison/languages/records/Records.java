import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.ArrayList;
import java.util.concurrent.*;

/**
 * Measures buffered ASCII records with one virtual thread per independent file.
 */
public class Records
{
	static void lane(boolean scan, Path dir, int lane, int n) throws IOException
	{
		if (scan)
		{
			try (var r = new BufferedReader(new InputStreamReader(Files.newInputStream(dir.resolve("in-" + lane)), StandardCharsets.US_ASCII), 131072))
			{
				int i = 0;
				for (String line; (line = r.readLine()) != null; ++i)
				{
					int a = line.indexOf(' '), b = line.indexOf(' ', a + 1);
					if (Integer.parseInt(line, 0, a, 10) != 123 || Integer.parseInt(line, a + 1, b, 10) != 100000 + i % 900000 ||
						Integer.parseInt(line, b + 1, line.length(), 10) != 456)
						throw new IOException("field mismatch");
				}
				if (i != n)
					throw new IOException("record count");
			}
		}
		else
		{
			try (var w = new BufferedWriter(new OutputStreamWriter(Files.newOutputStream(dir.resolve("out-" + lane)), StandardCharsets.US_ASCII), 131072))
			{
				for (int i = 0; i < n; i++)
					w.write("123 " + (100000 + i % 900000) + " 456\n");
			}
		}
	}
	static void batch(ExecutorService pool, boolean scan, Path dir, int lanes, int n) throws Exception
	{
		var jobs = new ArrayList<Future<Void>>();
		for (int i = 0; i < lanes; i++)
		{
			final int k = i;
			jobs.add(pool.submit(() -> {
				lane(scan, dir, k, n);
				return null;
			}));
		}
		for (var j : jobs)
			j.get();
	}
	public static void main(String[] args) throws Exception
	{
		boolean scan = args[0].equals("scan");
		Path dir = Path.of(args[1]);
		int lanes = Integer.parseInt(args[2]), n = Integer.parseInt(args[3]), r = Integer.parseInt(args[4]);
		try (var pool = Executors.newVirtualThreadPerTaskExecutor())
		{
			batch(pool, scan, dir, lanes, n);
			long t = System.nanoTime();
			for (int i = 0; i < r; i++)
				batch(pool, scan, dir, lanes, n);
			System.out.println((System.nanoTime() - t) / 1e9);
		}
	}
}
