// Format and scan independent regular files with Node promises and bounded buffers.
import { open } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
const [mode, dir, laneArg, countArg, repeatArg] = process.argv.slice(2);
const lanes = Number(laneArg), count = Number(countArg), repeats = Number(repeatArg);
async function lane(index) {
  const writing = mode === 'print';
  const file = await open(`${dir}/${writing ? 'out' : 'in'}-${index}`, writing ? 'w' : 'r');
  try {
    if (writing) {
      const buffer = Buffer.allocUnsafe(131072);
      let used = 0;
      async function flush() {
        for (let pos = 0; pos < used;) {
          const {bytesWritten} = await file.write(buffer, pos, used - pos);
          if (!bytesWritten) throw new Error('short output');
          pos += bytesWritten;
        }
        used = 0;
      }
      for (let i = 0; i < count; ++i) {
        const line = `123 ${100000+i%900000} 456\n`;
        if (buffer.length - used < line.length) await flush();
        used += buffer.write(line, used, 'ascii');
      }
      await flush();
    } else {
      const buffer = Buffer.allocUnsafe(131072);
      let carry = '', i = 0;
      for (;;) {
        const {bytesRead} = await file.read(buffer, 0, buffer.length);
        if (bytesRead === 0) break;
        const lines = (carry + buffer.toString('ascii', 0, bytesRead)).split('\n');
        carry = lines.pop();
        for (const line of lines) {
          const fields = line.split(' ');
          if (fields.length !== 3 || Number(fields[0]) !== 123 || Number(fields[1]) !== 100000+i%900000 || Number(fields[2]) !== 456)
            throw new Error('field mismatch');
          i++;
        }
      }
      if (carry || i !== count) throw new Error('record count');
    }
  } finally { await file.close(); }
}
const measured = !!process.env.FAST_IO_BENCH_PHASES;
async function batch() {
  if (!measured) return Promise.all(Array.from({length: lanes}, (_, i) => lane(i)));
  const issuer = process.threadCpuUsage(), processStart = process.cpuUsage(), begin = process.hrtime.bigint();
  const jobs = Array.from({length: lanes}, (_, i) => lane(i));
  const returned = process.hrtime.bigint();
  await Promise.all(jobs);
  const end = process.hrtime.bigint(), cpu = process.threadCpuUsage(issuer), all = process.cpuUsage(processStart);
  console.log(`phase,${returned-begin},${end-begin},${1000*(cpu.user+cpu.system)},${1000*(all.user+all.system)}`);
}
await batch(); const start = performance.now();
for (let i = 0; i < repeats; ++i) await batch();
console.log((performance.now() - start) / 1000);
