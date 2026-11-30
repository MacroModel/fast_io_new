//! Verifies buffered ASCII records using one Tokio io_uring coroutine per independent file.
use std::{
    env,
    io::{self, Write},
    path::Path,
    time::Instant,
};
use tokio_uring::{
    fs::{File, OpenOptions},
    spawn,
};

/// Parse a decimal field directly from bytes, including an overflow check for arbitrary input.
#[cfg(feature = "byte-records")]
#[inline]
fn decimal(bytes: &mut &[u8]) -> Option<u32> {
    while bytes.first().is_some_and(u8::is_ascii_whitespace) {
        *bytes = &bytes[1..];
    }
    let mut value = 0u32;
    let start = bytes.len();
    while let Some(digit) = bytes.first().map(|x| x.wrapping_sub(b'0')) {
        if digit >= 10 {
            break;
        }
        value = value.checked_mul(10)?.checked_add(u32::from(digit))?;
        *bytes = &bytes[1..];
    }
    (start != bytes.len()).then_some(value)
}

/// Check the three numeric values and reject any fourth field on the same line.
#[inline]
fn matches_record(line: &[u8], index: usize) -> bool {
    #[cfg(feature = "byte-records")]
    {
        let mut bytes = line;
        decimal(&mut bytes) == Some(123)
            && decimal(&mut bytes) == Some((100000 + index % 900000) as u32)
            && decimal(&mut bytes) == Some(456)
            && bytes.iter().all(u8::is_ascii_whitespace)
    }
    #[cfg(not(feature = "byte-records"))]
    {
        let mut fields = std::str::from_utf8(line)
            .unwrap()
            .split_ascii_whitespace()
            .map(|s| s.parse::<usize>().unwrap());
        (fields.next(), fields.next(), fields.next(), fields.next())
            == (Some(123), Some(100000 + index % 900000), Some(456), None)
    }
}

async fn lane(scan: bool, dir: &Path, k: usize, count: usize) -> io::Result<()> {
    const CAP: usize = 131072;
    if scan {
        let input = File::open(dir.join(format!("in-{k}"))).await?;
        let mut bytes = vec![0; CAP];
        let mut carry = Vec::with_capacity(CAP + 32);
        let mut offset = 0;
        let mut i = 0;
        loop {
            let (res, returned) = input.read_at(bytes, offset).await;
            bytes = returned;
            let n = res?;
            if n == 0 {
                break;
            }
            offset += n as u64;
            carry.extend_from_slice(&bytes[..n]);
            if let Some(end) = carry.iter().rposition(|&c| c == b'\n') {
                for line in carry[..end].split(|&c| c == b'\n') {
                    if !matches_record(line, i) {
                        return Err(io::Error::other("field mismatch"));
                    }
                    i += 1;
                }
                carry.drain(..=end);
            }
        }
        if !carry.is_empty() || i != count {
            return Err(io::Error::other("record count"));
        }
        input.close().await
    } else {
        let out = OpenOptions::new()
            .write(true)
            .truncate(true)
            .open(dir.join(format!("out-{k}")))
            .await?;
        let mut data = Vec::with_capacity(CAP);
        let mut offset = 0;
        for i in 0..count {
            writeln!(data, "123 {} 456", 100000 + i % 900000)?;
            if data.len() + 32 >= CAP || i + 1 == count {
                let n = data.len();
                let (status, mut returned) = out.write_all_at(data, offset).await;
                status?;
                offset += n as u64;
                returned.clear();
                data = returned;
            }
        }
        out.close().await
    }
}
/// Read a Linux CPU clock at the batch boundary.
fn cpu_time(id: libc::clockid_t) -> u64 {
    let mut time = libc::timespec { tv_sec: 0, tv_nsec: 0 };
    assert_eq!(unsafe { libc::clock_gettime(id, &mut time) }, 0);
    (time.tv_sec as u64)*1_000_000_000 + time.tv_nsec as u64
}
async fn batch(scan: bool, dir: &Path, lanes: usize, n: usize) -> io::Result<()> {
    let clocks = env::var_os("FAST_IO_BENCH_PHASES").map(|_| (cpu_time(libc::CLOCK_THREAD_CPUTIME_ID), cpu_time(libc::CLOCK_PROCESS_CPUTIME_ID), Instant::now()));
    let mut jobs = Vec::new();
    for k in 0..lanes {
        let directory = dir.to_owned();
        jobs.push(spawn(async move { lane(scan, &directory, k, n).await }));
    }
    let issued = clocks.map(|(_,_,start)| start.elapsed().as_nanos());
    for job in jobs {
        job.await.unwrap()?;
    }
    if let Some((issuer,process,start)) = clocks {
        let end = start.elapsed().as_nanos();
        println!("phase,{},{},{},{}", issued.unwrap(),end,cpu_time(libc::CLOCK_THREAD_CPUTIME_ID)-issuer,cpu_time(libc::CLOCK_PROCESS_CPUTIME_ID)-process);
    }
    Ok(())
}
fn main() -> io::Result<()> {
    let args: Vec<_> = env::args().collect();
    let scan = args[1] == "scan";
    let dir = Path::new(&args[2]);
    let lanes = args[3].parse().unwrap();
    let n = args[4].parse().unwrap();
    let runs: usize = args[5].parse().unwrap();
    tokio_uring::start(async {
        batch(scan, dir, lanes, n).await?;
        let start = Instant::now();
        for _ in 0..runs {
            batch(scan, dir, lanes, n).await?;
        }
        println!("{}", start.elapsed().as_secs_f64());
        Ok(())
    })
}
