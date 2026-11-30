//! An independently owned, movable handle retains its pinned producer and receipt through consumption.
use std::future::{poll_fn, Future};
use std::pin::Pin;
use std::task::{Context, Poll, Waker};

struct Producer {
    leading: u32,
    suffix: u32,
    entered: bool,
    paused: bool,
    complete: bool,
    parked: Option<Waker>,
    spelling: [u8; 16],
}

impl Future for Producer {
    type Output = u32;
    fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<u32> {
        let this = self.get_mut();
        assert!(!this.complete);
        this.entered = true;
        if this.paused {
            this.parked = Some(cx.waker().clone());
            return Poll::Pending;
        }
        this.spelling[0] = b'0' + this.leading as u8;
        let mut temp = itoa::Buffer::new();
        let suffix = temp.format(this.suffix).as_bytes();
        this.spelling[1..1 + suffix.len()].copy_from_slice(suffix);
        let result = std::str::from_utf8(&this.spelling[..1 + suffix.len()])
            .unwrap().parse().unwrap();
        this.complete = true;
        Poll::Ready(result)
    }
}

async fn observed<const WATCH: bool>(a: u32, b: u32) -> u32 {
    let producer = Box::pin(Producer {
        leading: a, suffix: b, entered: false, paused: WATCH, complete: false,
        parked: None, spelling: [0; 16],
    });
    let mut producer = producer;
    if WATCH {
        poll_fn(|cx| {
            assert!(producer.as_mut().poll(cx).is_pending());
            assert!(producer.entered && !producer.complete);
            Poll::Ready(())
        }).await;
        // Move the owning handle while the producer remains at the same stable address.
        let moved = producer;
        producer = moved;
        producer.as_mut().get_mut().paused = false;
        producer.as_mut().get_mut().parked.take().unwrap().wake();
    }
    let result = producer.as_mut().await;
    assert!(producer.entered && producer.complete);
    result
}

fn main() {
    let args: Vec<_> = std::env::args().collect();
    let count: u32 = args[2].parse().unwrap();
    let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
    let mut seed = 31337u32;
    let mut sum = 0u64;
    let start = std::time::Instant::now();
    rt.block_on(async {
        for _ in 0..count {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let a = 1 + (seed >> 16) % 9;
            let b = seed % 10000;
            sum += if args[1] == "started" {
                observed::<true>(a, b).await
            } else {
                observed::<false>(a, b).await
            } as u64;
        }
    });
    println!("{},{},{}", count, sum, start.elapsed().as_nanos());
}
