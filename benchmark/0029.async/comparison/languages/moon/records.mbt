///|
/// Formats or scans independently owned files and verifies each decoded integer.
async fn record_batch(
  mode : String,
  directory : String,
  lanes : Int32,
  n : Int32,
) -> Unit {
  @async.with_task_group(group => {
    for k in 0..<lanes {
      group.spawn_bg(() => {
        if mode == "print" {
          let out = @fs.open(
            "\{directory}/out-\{k}",
            mode=WriteOnly,
            create_mode=TruncateExisting,
          )
          defer out.close()
          let bytes = @buffer.new(size_hint=131072)
          for i in 0..<n {
            let v = 100000 + i % 900000
            bytes.write_string_utf8("123 \{v} 456\n")
            if bytes.length() + 32 >= 131072 || i + 1 == n {
              out.write(bytes.to_bytes())
              bytes.reset()
            }
          }
        } else {
          let input = @fs.open("\{directory}/in-\{k}", mode=ReadOnly)
          defer input.close()
          let mut i = 0
          while input.read_until(b"\n", include_delimiter=false) is Some(line) {
            let fields = @utf8.decode(line).split(" ").to_array()
            if fields.length() != 3 ||
              @string.parse_int(fields[0]) != 123 ||
              @string.parse_int(fields[1]) != 100000 + i % 900000 ||
              @string.parse_int(fields[2]) != 456 {
              abort("field mismatch")
            }
            i += 1
          }
          if i != n {
            abort("record count")
          }
        }
      })
    }
  })
}

///|
/// Times the complete open/format-or-scan/close interval after one warm batch.
async fn run_records(
  mode : String,
  directory : String,
  lanes : Int32,
  count : Int32,
  repeats : Int32,
) -> Unit {
  record_batch(mode, directory, lanes, count)
  let start = @async.now()
  for _i in 0..<repeats {
    record_batch(mode, directory, lanes, count)
  }
  println((@async.now() - start).to_double() / 1000.0)
}
