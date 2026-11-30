///|
/// Copies independent files using the standard native async reader and writer.
async fn copy_batch(directory : String, lanes : Int32, reader : Bool) -> Unit {
  @async.with_task_group(group => {
    for i in 0..<lanes {
      group.spawn_bg(() => {
        let source = @fs.open("\{directory}/in-\{i}", mode=ReadOnly)
        defer source.close()
        let sink = @fs.open("\{directory}/out-\{i}", mode=ReadWrite)
        defer sink.close()
        if reader {
          sink.write_reader(source)
        } else {
          // Each task exclusively owns its block until the write has completed.
          let buffer = FixedArray::make(131072, b'\x00')
          for ;; {
            let n = source.read_into(buffer)
            if n == 0 {
              break
            }
            sink.write(buffer.unsafe_reinterpret_as_bytes()[:n])
          }
        }
      })
    }
  })
}

///|
/// The harness verifies file sizes and hashes outside the timed interval.
async fn main {
  let args = @env.args()
  if args[1] == "records" {
    run_records(
      args[2],
      args[3],
      @string.parse_int(args[4]),
      @string.parse_int(args[5]),
      @string.parse_int(args[6]),
    )
    return
  }
  // A leading mode keeps the common directory/lanes/repetitions CLI usable by the runner.
  let reader = args.length() == 5 && args[1] == "reader"
  let offset = if reader { 1 } else { 0 }
  let directory = args[1 + offset]
  let lanes = @string.parse_int(args[2 + offset])
  let repetitions = @string.parse_int(args[3 + offset])
  copy_batch(directory, lanes, reader)
  let start = @async.now()
  for _i in 0..<repetitions {
    copy_batch(directory, lanes, reader)
  }
  println((@async.now() - start).to_double() / 1000.0)
}
