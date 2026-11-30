//! Format two decimal fragments and parse the result with a single outstanding conversion.

fn convert(a: u32, b: u32) -> u32 {
    let mut buf = [0; 16];
    buf[0] = b'0' + a as u8;
    let mut temp = itoa::Buffer::new();
    let suffix = temp.format(b).as_bytes();
    buf[1..1 + suffix.len()].copy_from_slice(suffix);
    std::str::from_utf8(&buf[..1 + suffix.len()]).unwrap().parse().unwrap()
}

async fn compute(a: u32, b: u32) -> u32 {
    convert(a, b)
}

/// A single optional, privately driven start before formatting. The caller owns the saved suffix and can join later.
async fn observed<const WATCH: bool>(a: u32, b: u32) -> u32 {
    use std::cell::{Cell, RefCell};
    use std::future::{poll_fn, Future};
    use std::task::{Poll, Waker};

    let mut temp = itoa::Buffer::new();
    let spelling = temp.format(b).as_bytes();
    let mut owned = [0u8; 16];
    owned[1..1 + spelling.len()].copy_from_slice(spelling);
    let end = 1 + spelling.len();
    let entered = Cell::new(false);
    let paused = Cell::new(WATCH);
    let complete = Cell::new(false);
    let parked = RefCell::new(None::<Waker>);
    let producer = async {
        poll_fn(|cx| {
            entered.set(true);
            if paused.get() {
                parked.replace(Some(cx.waker().clone()));
                Poll::Pending
            } else {
                Poll::Ready(())
            }
        }).await;
        owned[0] = b'0' + a as u8;
        let result = std::str::from_utf8(&owned[..end]).unwrap().parse().unwrap();
        complete.set(true);
        result
    };
    let mut producer = std::pin::pin!(producer);
    if WATCH {
        poll_fn(|cx| {
            assert!(producer.as_mut().poll(cx).is_pending() && entered.get() && !complete.get());
            Poll::Ready(())
        }).await;
        paused.set(false);
        parked.take().unwrap().wake();
    }
    let result = producer.await;
    assert!(entered.get() && complete.get());
    result
}

fn next(seed: &mut u32) -> (u32, u32) {
    *seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
    (1 + (*seed >> 16) % 9, *seed % 10000)
}

fn main() {
    let args: Vec<_> = std::env::args().collect();
    let count: u32 = args[2].parse().unwrap();
    let mut seed = 31337u32;
    let mut sum = 0u64;
    let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
    let start = std::time::Instant::now();
    match args[1].as_str() {
        "sync" => {
            for _ in 0..count {
                let (a, b) = next(&mut seed);
                sum += convert(a, b) as u64;
            }
        }
        "async" => rt.block_on(async {
            for _ in 0..count {
                let (a, b) = next(&mut seed);
                sum += compute(a, b).await as u64;
            }
        }),
        "observable" => rt.block_on(async {
            for _ in 0..count {
                let (a, b) = next(&mut seed);
                sum += observed::<false>(a, b).await as u64;
            }
        }),
        "started" => rt.block_on(async {
            for _ in 0..count {
                let (a, b) = next(&mut seed);
                sum += observed::<true>(a, b).await as u64;
            }
        }),
        // Re-enter the same runtime for each already-ready conversion.
        "block-one" => {
            for _ in 0..count {
                let (a, b) = next(&mut seed);
                sum += rt.block_on(compute(a, b)) as u64;
            }
        }
        // This join really returns Pending once, wakes the task and is polled again.
        "yield" => rt.block_on(async {
            for _ in 0..count {
                let (a, b) = next(&mut seed);
                tokio::task::yield_now().await;
                sum += compute(a, b).await as u64;
            }
        }),
        "spawn" => rt.block_on(async {
            for _ in 0..count {
                let (a, b) = next(&mut seed);
                sum += tokio::spawn(compute(a, b)).await.unwrap() as u64;
            }
        }),
        _ => panic!("unknown conversion variant"),
    }
    println!("{},{},{}", count, sum, start.elapsed().as_nanos());
}
