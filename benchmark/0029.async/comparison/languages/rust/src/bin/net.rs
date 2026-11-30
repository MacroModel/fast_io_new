//! Echoes the same nonblocking descriptors on a single Tokio epoll issuer.
use std::io::{self, ErrorKind};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use tokio::io::unix::AsyncFd;

/// Waits for a readable descriptor and preserves the full partial-read boundary.
async fn read(input: &AsyncFd<OwnedFd>, bytes: &mut [u8]) -> io::Result<usize> {
    loop {
        let mut ready = input.readable().await?;
        match ready.try_io(|fd| {
            // The kernel writes within the borrowed, initialized buffer.
            let result = unsafe { libc::read(fd.as_raw_fd(), bytes.as_mut_ptr().cast(), bytes.len()) };
            if result < 0 { Err(io::Error::last_os_error()) } else { Ok(result as usize) }
        }) {
            Ok(Err(error)) if error.kind() == ErrorKind::Interrupted => continue,
            Ok(result) => return result,
            Err(_) => continue,
        }
    }
}

/// Commits each suffix before reusing the receive buffer.
async fn write_all(output: &AsyncFd<OwnedFd>, mut bytes: &[u8]) -> io::Result<()> {
    while !bytes.is_empty() {
        let mut ready = output.writable().await?;
        match ready.try_io(|fd| {
            // The immutable slice remains valid across this synchronous nonblocking syscall.
            let result = unsafe { libc::write(fd.as_raw_fd(), bytes.as_ptr().cast(), bytes.len()) };
            if result < 0 { Err(io::Error::last_os_error()) } else { Ok(result as usize) }
        }) {
            Ok(Ok(0)) => return Err(ErrorKind::WriteZero.into()),
            Ok(Ok(count)) => bytes = &bytes[count..],
            Ok(Err(error)) if error.kind() == ErrorKind::Interrupted => continue,
            Ok(Err(error)) => return Err(error),
            Err(_) => continue,
        }
    }
    Ok(())
}

/// Owns each inherited descriptor once and checks the complete stream length at EOF.
async fn serve(source: i32, sink: i32, expected: usize) -> io::Result<()> {
    // The driver owns the other ends and passes each server endpoint to a single lane.
    let input = AsyncFd::new(unsafe { OwnedFd::from_raw_fd(source) })?;
    let other = if source != sink {
        Some(AsyncFd::new(unsafe { OwnedFd::from_raw_fd(sink) })?)
    } else {
        None
    };
    let output = other.as_ref().unwrap_or(&input);
    let mut bytes = vec![0u8; 32768];
    let mut total = 0;
    loop {
        let size = read(&input, &mut bytes).await?;
        if size == 0 { break; }
        write_all(output, &bytes[..size]).await?;
        total += size;
    }
    assert_eq!(total, expected);
    Ok(())
}

fn main() -> io::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 5 && args.len() != 19 { std::process::exit(2); }
    let expected = args[2].parse().expect("invalid expected byte count");
    tokio::runtime::Builder::new_current_thread().enable_io().build()?.block_on(async {
        let mut jobs = tokio::task::JoinSet::new();
        for pair in args[3..].chunks_exact(2) {
            let source = pair[0].parse().expect("invalid source descriptor");
            let sink = pair[1].parse().expect("invalid sink descriptor");
            jobs.spawn(serve(source, sink, expected));
        }
        while let Some(job) = jobs.join_next().await { job??; }
        Ok(())
    })
}
