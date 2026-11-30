import { open } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

const [directory, n, repetitions] = process.argv.slice(2);

// An independent reusable block belongs to each outstanding read/write pair.
async function lane(i, buffer) {
  const source = await open(directory + '/in-' + i, 'r');
  try {
    const sink = await open(directory + '/out-' + i, 'r+');
    try {
      for (;;) {
        const { bytesRead } = await source.read(buffer);
        if (!bytesRead) break;
        let offset = 0;
        while (offset < bytesRead) {
          const { bytesWritten } = await sink.write(buffer, offset, bytesRead - offset);
          if (!bytesWritten) throw new Error('write made no progress');
          offset += bytesWritten;
        }
      }
    } finally { await sink.close(); }
  } finally { await source.close(); }
}
const blocks = Array.from({length: Number(n)}, () => Buffer.allocUnsafe(131072));
const batch = () => Promise.all(blocks.map((buffer, i) => lane(i, buffer)));
await batch();
const start = performance.now();
for (let i = 0; i < Number(repetitions); ++i) await batch();
console.log((performance.now() - start) / 1000);
