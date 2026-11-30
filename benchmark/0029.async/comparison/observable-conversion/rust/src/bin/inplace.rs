//! Commits a checked decimal spelling to a borrowed cell, optionally parking at one or two starts.
use std::cell::{Cell, RefCell};
use std::future::{poll_fn, Future};
use std::pin::Pin;
use std::task::{Poll, Waker};

const SOURCE: u8 = 1;
const TARGET: u8 = 2;
const UNTOUCHED: u32 = u32::MAX;

struct Starts {
    entered: Cell<u8>,
    paused: Cell<u8>,
    waker: RefCell<Option<Waker>>,
}

impl Starts {
    async fn publish<const WATCH: bool>(&self, which: u8) {
        self.entered.set(self.entered.get() | which);
        if WATCH {
            poll_fn(|cx| {
                if self.paused.get() & which != 0 {
                    self.waker.replace(Some(cx.waker().clone()));
                    Poll::Pending
                } else {
                    Poll::Ready(())
                }
            }).await;
        }
    }

    async fn until(&self, which: u8, out: &Cell<u32>, mut producer: Pin<&mut impl Future>) {
        let expected = (self.entered.get() | which, UNTOUCHED);
        poll_fn(|cx| {
            assert!(producer.as_mut().poll(cx).is_pending());
            assert_eq!((self.entered.get(), out.get()), expected);
            assert!(self.waker.borrow().is_some());
            Poll::Ready(())
        }).await;
        self.paused.set(self.paused.get() & !which);
        self.waker.take().unwrap().wake();
    }
}

fn parse(text: &[u8]) -> u32 {
    std::str::from_utf8(text).unwrap().parse().unwrap()
}

async fn write<const S: bool,const T: bool,const W: bool>(out: &Cell<u32>, a: u32, b: u32) {
    let mut number = itoa::Buffer::new();
    let suffix = number.format(b).as_bytes();
    let len = suffix.len() + 1;
    let mut text = [0u8; 16];
    text[1..len].copy_from_slice(suffix);
    if !S && !T {
        text[0] = b'0' + a as u8;
        out.set(parse(&text[..len]));
        return;
    }
    let flags = (if S { SOURCE } else { 0 }) | (if T { TARGET } else { 0 });
    let starts = Starts {
        entered: Cell::new(0),
        paused: Cell::new(if W { flags } else { 0 }),
        waker: RefCell::new(None),
    };
    let producer = async {
        if S {
            starts.publish::<W>(SOURCE).await;
        }
        text[0] = b'0' + a as u8;
        if T {
            starts.publish::<W>(TARGET).await;
        }
        out.set(parse(&text[..len]));
    };
    let mut producer = std::pin::pin!(producer);
    if W && S {
        starts.until(SOURCE, out, producer.as_mut()).await;
    }
    if W && T {
        starts.until(TARGET, out, producer.as_mut()).await;
    }
    producer.await;
    assert_eq!(starts.entered.get(), flags);
}

async fn batch<const S: bool,const T: bool,const W: bool>(records: u32) -> u64 {
    let mut seed = 31337u32;
    let mut sum = 0;
    for _ in 0..records {
        seed = 1664525u32.wrapping_mul(seed).wrapping_add(1013904223);
        let target = Cell::new(UNTOUCHED);
        write::<S,T,W>(&target, 1+(seed>>16)%9, seed%10000).await;
        sum += target.get() as u64;
    }
    sum
}

fn main() {
    let args: Vec<_> = std::env::args().collect();
    let n = args[2].parse().unwrap();
    let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
    let start = std::time::Instant::now();
    let sum = match args[1].as_str() {
        "plain" => rt.block_on(batch::<false,false,false>(n)),
        "source" => rt.block_on(batch::<true,false,false>(n)),
        "target" => rt.block_on(batch::<false,true,false>(n)),
        "both" => rt.block_on(batch::<true,true,false>(n)),
        "source-started" => rt.block_on(batch::<true,false,true>(n)),
        "target-started" => rt.block_on(batch::<false,true,true>(n)),
        "both-started" => rt.block_on(batch::<true,true,true>(n)),
        _ => panic!("unknown mode"),
    };
    println!("{},{},{}", n,sum,start.elapsed().as_nanos());
}
