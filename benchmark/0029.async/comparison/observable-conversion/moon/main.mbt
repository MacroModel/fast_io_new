///|
/// Converts the same two decimal fragments as the native-language fixtures.
fn convert(a : UInt, b : UInt) -> Int raise {
  @string.parse_int("\{a}\{b}")
}

///|
/// An immediately awaited computation runs on the current native async task.
async fn convert_async(a : UInt, b : UInt) -> Int {
  convert(a, b)
}

///|
/// The async clock reports milliseconds. Each timed batch processes millions of values.
async fn main {
  let args = @env.args()
  let n = @string.parse_int(args[2])
  let asynchronous = args[1] == "async"
  let mut seed = 31337U
  let mut sum = 0L
  let start = @async.now()
  for _ in 0..<n {
    seed = seed * 1664525U + 1013904223U
    let a = 1U + (seed >> 16) % 9U
    let b = seed % 10000U
    let value = if asynchronous { convert_async(a, b) } else { convert(a, b) }
    sum += value.to_int64()
  }
  let ns = (@async.now() - start) * 1000000L
  println("\{n},\{sum},\{ns}")
}
