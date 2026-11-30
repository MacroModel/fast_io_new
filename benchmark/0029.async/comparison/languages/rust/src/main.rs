//! Uses the Tokio io_uring runtime and one owned reusable I/O buffer per lane.
use std::{env, io, path::Path, time::Instant};
use tokio_uring::{fs::OpenOptions, fs::File, spawn};

async fn lane(directory: &Path, i: usize) -> io::Result<()> {
    let input = File::open(directory.join(format!("in-{i}"))).await?;
    let output = OpenOptions::new().write(true).open(directory.join(format!("out-{i}"))).await?;
    let mut block = vec![0u8; 131072];
    let mut offset = 0u64;
    loop {
        let (result, returned) = input.read_at(block, offset).await;
        block = returned;
        let n = result?;
        if n == 0 { break; }
        use tokio_uring::buf::{BoundedBuf, Slice};
        let slice: Slice<Vec<u8>> = block.slice(..n);
        let (result, returned) = output.write_all_at(slice, offset).await;
        result?;
        block = returned.into_inner();
        offset += n as u64;
    }
    output.close().await?;
    input.close().await
}

async fn batch(directory: &Path, lanes: usize) -> io::Result<()> {
    let mut tasks = Vec::with_capacity(lanes);
    for i in 0..lanes {
        let directory = directory.to_path_buf();
        tasks.push(spawn(async move { lane(&directory, i).await }));
    }
    for task in tasks { task.await.unwrap()?; }
    Ok(())
}

fn main() -> io::Result<()> {
    let args: Vec<_> = env::args().collect();
    let directory = Path::new(&args[1]);
    let lanes = args[2].parse().unwrap();
    let repeats: usize = args[3].parse().unwrap();
    tokio_uring::start(async {
        batch(directory, lanes).await?;
        let start = Instant::now();
        for _ in 0..repeats { batch(directory, lanes).await?; }
        println!("{}", start.elapsed().as_secs_f64());
        Ok(())
    })
}
