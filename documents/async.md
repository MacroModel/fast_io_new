# Observable starts in asynchronous I/O

An observable point identifies where a provider starts selected asynchronous work. For example, an encoder may prepare a header synchronously, enter A, normalize a block synchronously, enter B and finish synchronously. This execution has two observable starts. The coroutine responsible for A determines when A finishes. It may run inline, suspend repeatedly or fail after its start has already been observed. A point observer gains no permission to reuse a borrowed buffer. [Chinese design contract](async-design-zh.txt)

## Marking the operand

```cpp
using fast_io::mnp::async;
using fast_io::io::print;

print(async(file), "id=", 2).get();
print(fast_io::cond_utf8_gbk(async(file)), text).get();
print(async(fast_io::cond_utf8_gbk(file)), text).get();
print(async(fast_io::cond_utf8_gbk(async(file))), async(document), "!").get();
```

The second call selects the file. The third selects the converter. The fourth selects the converter, the file and an application-provided formatter for `document`. A literal and an ordinary integer use the synchronous formatting protocol. The format frontend preserves the identity of each field when lowering to print. Native files offer a transport operation in each supported direction. A file-buffer hit may satisfy the call entirely in memory.

`async<>(x)` selects all local starts exposed by `x`. `async<E::a, E::c>(x)` names selected starts in the provider's local domain. A descriptor retains its child's expression, directional character types, algorithm parameters and ownership. The I/O algorithm binds the expression for the actual direction and argument pack. Two instances of the same converter have separate identities. Steps without a selection use their synchronous protocol when their inputs are ready.

A fileless conversion uses a coroutine for its selected providers. A cursor records an unobserved start directly in the bound graph. With an active subscriber it can suspend there and resume later. Clang can embed the frame of a directly awaited temporary task in its parent because the awaiter retains the child until it is consumed or destroyed. Named operations can escape, can be observed before their final join, and keep their own lifetime. [Measured coroutine and frame costs](../benchmark/0029.async/comparison/observable-conversion/README.md)

The compiler checks the marker even when it is never passed to an I/O function. `async(2)` is ill-formed. An ordinary integer still formats synchronously beside a marked operand. Each explicit selector must be a distinct, representable, nonnegative index in the provider's range or a member of the provider's selector enum with such an index. Duplicate numeric and enum spellings of the same index are duplicates. For a duplex object the marker first needs one valid use. The I/O call then checks its actual direction, value category and character domain. Selecting a child requires a marker on that child. Selecting an outer layer requires the outer provider's own asynchronous capability. These checks and the construction of the observation graph are compile-time operations.

```cpp
auto read_job  = fast_io::io::transmit(async(input), output);
read_job.get();
auto write_job = fast_io::io::transmit(input, async(output));
write_job.get();
auto both      = fast_io::io::transmit(async(input), async(output));
both.get();
```

A plain `io::transmit(input, output)` calls the synchronous implementation. A compatible native device pair can copy in the kernel. A transformed pair must preserve the converter's output, cursor positions, error behavior and checked finish. [Transfer example](../examples/0044.async/transmit.cc)

## Positioned, Region, and protocol I/O

```cpp
namespace io = fast_io::io;
namespace ops = fast_io::operations;
using fast_io::mnp::async;

io::pprint(async(file), 0, "left", "right").get();
char left[4], right[5];
fast_io::async::wait_all(ops::pread_all(async(file), 0, left, sizeof left),
                         ops::pread_all(async(file), 4, right, sizeof right));

auto reg = ops::establish_file_region(file, 0u, 64u);
io::rprint(async(reg), 9u, ":bounded").get();
```

`fast_io::operations::pread_all` reads the requested byte count at the given explicit byte offset without mutating any shared stream cursor, while `fast_io::operations::rread_all` / `rwrite_all` and `io::rprint` / `rscan` enforce strict `[0, region_size)` bounds without extending the underlying file. Keep borrowed destinations alive until completion. `io::pprint`, `io::pprintln`, `io::rprint` and `io::rprintln` format ordinary fields when the call is issued and return the ending byte offset on completion. An rvalue endpoint passed to `mnp::async` is owned by the operation when the marker is passed by value or moved into the call. [Runnable file example](../examples/0044.async/positioned_file.cc) · [Three I/O models example](../examples/0044.async/stream_positioned_region_models.cc)

With the protocol coroutine driver included, a TLS session uses `co_await io::handshake(async(session))` and `co_await io::close_write(async(session))`. The synchronous forms take the session directly. Multiple connections can make progress independently. Complete each control operation before issuing the next one on the same session. [TLS examples](secure-protocols-zh.txt)

## Converting values in memory

```cpp
using fast_io::mnp::async;
auto operation = fast_io::io::to<unsigned>(async(numeral), 7u);
auto number = operation.get();
auto update = fast_io::io::inplace_to(async(destination), "12", async(numeral));
update.get();
auto text = fast_io::concat_std("value = ", async(numeral)).get();
```

Here `numeral` supplies an asynchronous print provider and `destination` supplies an asynchronous scan provider. An ordinary destination can also receive a marked source. A returning conversion numbers its source arguments from zero. An in-place conversion reserves position zero for the destination and numbers the sources from one. A formatted conversion retains these positions when the grammar inserts literal spans. Its marked sources accept the ordinary replacement fields `{}` or `%s` and escaped delimiters. A marked target with ordinary sources accepts the usual format grammar.

Unmarked fields have their spelling fixed before the call returns. A plain integer with a side-effect-free library formatter can be captured by value and rendered directly into the final buffer. An ordinary custom formatter is evaluated at issue. Each marked source supplies its own capture, and an in-place target remains bound until the operation releases it. A provider can publish a start and suspend before producing the first byte. Joining delivers the result or the configured exception. `to<T>` uses the target's scanner. `concat` preserves all characters, including whitespace and embedded zeroes. The working buffer has no observation point. [Executable source and target examples](../tests/0042.async/conversion.cc)

A conversion's last source establishes where its input ends. A refillable stream can present `"12"` in the current buffer and `"3"` in the next. In a conversion, a producer may promise that all of its steps together emit at most one code unit. Combining this producer with the literal `"23"` gives the target a maximum of three units at compile time. The target still validates the actual characters. A bounded decimal conversion to an 8-bit number must still detect overflow. An unknown source bound keeps the ordinary scanner. The full contract specifies how bounds compose and which cursor, error and target effects a specialized scanner must preserve. [Conversion concepts](../include/fast_io_core_impl/concepts/to.h) · [Public dispatch tests](../tests/0002.printscan/to_spelling_bound.cc)

### When a value or a borrowed object may be used

`to<T>(src)` returns a usable `T`. With `to<T>(async(src))`, the initiating call returns an operation. Consume it once with `co_await` or `.get()`. Success delivers the complete value by value, and failure delivers the configured exception. `status().done()` covers both outcomes. The result can outlive the operation. A custom scanner that returns a view must give its backing storage the lifetime promised by the result type. The operation's temporary spelling expires. `concat_std(async(src))` follows the same publication rule and preserves the entire formatted sequence. The declared result type introduces zero observation points. A source that supplies asynchronous formatting can contribute its own points to either operation.

A user-defined move constructor can fail while delivering `T`, after every provider has already finished. The consuming join reports the original exception. The operation then reports both `done()` and `error`, and each provider keeps its previously recorded starts and skips. [Result-delivery regression](../tests/0042.async/conversion.cc)

`inplace_to` has a caller-owned destination with an existing identity. In the following forms, `dst` and `src` stand for application types that support the indicated roles.

```cpp
using fast_io::mnp::async;
using fast_io::io::inplace_to;

inplace_to(dst, src);
inplace_to(dst, async(src)).get();
inplace_to(async(dst), src).get();
inplace_to(async(dst), async(src)).get();
```

The second form borrows `dst` for its ordinary scanner while the source produces characters. The third binds the target's asynchronous scanner and fixes the ordinary source at issue. The fourth keeps the two provider states separate. Only produced code units can be consumed. The present fileless driver stages the sources before running a marked target. The target's cursor can consume several windows and publish its own starts. A successful parse authorizes one commit. The target's original storage must outlive the operation. Application code regains access after the final join, including when the join reports failure. An earlier release requires an explicit provider contract covering that storage and its last occurrence. [Conversion driver](../include/fast_io_freestanding_impl/async/conversion.h)

The same lifetime rule applies to `scan(async(input), x, y)` and a string passed as an output reference to `print`. A later failed scan can leave an earlier field committed. A failed write can leave an accepted prefix in the destination. A custom scanner or commit routine supplies its own exception guarantee. Waiting for completion ends the borrow and lets the caller inspect the resulting state. `transmit` borrows both endpoints through their last use and preserves any prefix already transferred. Inspect the result of `when_started` to distinguish entry into a selected step from a step that was skipped or failed before entry. With either outcome, continue to respect each resource's borrow. [Scan commit and error tests](../tests/0042.async/scan_delivery.cc) · [Construction example](../examples/0044.async/observable_values.cc)

Query a live operation on its issuing execution context, or externally synchronize access to it. `status()` copies the receipt and supplies no inter-thread synchronization. After a successful join, transferring the returned value or reusing the target on another thread follows the usual C++ ownership and synchronization rules.

In Rust, a future with `Output = T` hands the caller a `T` when polling produces `Ready`. A future holding `&mut dst` also carries an exclusive borrow that the language checks. In C++, the caller must keep that borrow valid. Once a formatter has copied its source into an independent snapshot, the original can be changed unless another operand still borrows the same storage. [Rust Future](https://doc.rust-lang.org/std/future/trait.Future.html) · [Rust references and borrowing](https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html)

## Provider and lifetime contracts

One converter has one or more ordered transformation steps. A provider can expose selected start positions inside those steps. Work on an individual block follows its dependencies. Across independent objects and blocks the operation uses a partial order. Starting the first output block need not wait for input EOF. A duplex protocol can require incoming control traffic during an application write.

A bounded streaming engine can explicitly authorize suspension between calls with `async_transcode_step_define(transcode_reserve_t<Engine>, std::bool_constant<Input>) -> std::true_type`. The cursor and any retained input must stay valid across those suspensions. A provider with its own local vocabulary can instead describe its direction with `async_local_points_define` and implement its progress publications. A synchronous engine remains usable around a marked child. The marker itself opens no file and allocates no transfer buffer. [Marker and nested stream regressions](../tests/0042.async/operand_selection.cc)

For a given prefix, nested output conversion runs from the outer converter inward, and input conversion runs from the physical source outward. In `print(out, a, b)` the commas fix the output positions of `a` and `b`. A destination that accepts partial records can receive an eligible prefix of `a` while `b` still has work to do. Message boundaries, authenticated release and whole-record interception can impose stronger dependencies on a particular invocation.

In `print(async(out), async(a), async(b))`, submitting bytes from `a` requires those bytes to be ready. Computing bytes for `b` can overlap the write of `a`. Committing bytes from `b` must preserve their position after all bytes from `a`. This distinction also applies between nested transforms for each block. A provider's local declaration determines the order of the selected starts in `async<P, Q>(x)`.

A marker on a converter selects work on that converter. The decorated driver invokes an unmarked leaf's ordinary read, write and flush on the current activation. If two TLS peers share an issuer and need each other's wire traffic to progress, mark each socket as well. A peer on an independent thread can progress while an unmarked socket call blocks. The C++ rules for evaluating call arguments apply while constructing the operands. The I/O dependencies above govern the later coroutine execution. [C++ function calls](https://eel.is/c++draft/expr.call#8) · [Two marked sockets on one issuer](../tests/integration/secure/tls.cc)

A writable window can be shared when its units, alignment, extent, exclusive access and visibility match the producer's needs. Commit only the initialized prefix. An asynchronous child may hold that prefix until completion. Where those proofs are unavailable the operation uses owned scratch. Authenticated decryption keeps tentative plaintext private until verification succeeds. Text conversion belongs on the application side of TLS. The wire must preserve arbitrary ciphertext bytes. [TLS record protection](https://www.rfc-editor.org/rfc/rfc8446.html#section-5.2) · [Authenticated decryption](https://www.rfc-editor.org/rfc/rfc5116.html#section-2.2)

A print operation binds stable content at issue. A value provider can transfer ownership, retain an immutable version, or materialize privately. A scan holds its writable target through its last outstanding use. The final join delivers the complete result or original failure. An optional resource-release contract can permit earlier reuse. Publishing a start alone cannot do so.

## Implementation and verification

The example formatter declares two ordered starts, enters each before emitting its bytes and owns a snapshot when the call returns. The Linux POSIX provider still describes the ordinary file transport using its submission/completion receipt. Both TLS 1.3 providers expose the ordered local starts `fast_io::protocol_stage::handshake` and `fast_io::protocol_stage::application_data`. An established session reports a selected handshake as `unused`. An application start means that the provider is about to process the application request, including a read that may return authenticated EOF. It grants no access to unverified plaintext. A failed handshake leaves the application start `unreached`. Each nested TLS instance and its wire keep their own marker and observation addresses. Custom providers that declare ordered starts expose the typed `when_started` interface. [Runnable formatter](../examples/0044.async/observable_values.cc) · [POSIX description](../include/fast_io_hosted/async/awaiters.h) · [Protocol adapter](../include/fast_io_unit/protocol_async.h)

The coroutine driver also supports resource-release receipts. A wait observes the event its provider declares. For a declared start, `when_started` can return before the provider calls the transport. A transport's `when_submitted` waits for admission or terminal disposition. A POSIX request in a prefix writer relays its admission to the public record while the writer retains the bytes. For a provider declaring A → B → C, selecting A and C preserves A → C even when B executes synchronously. Independent fields acquire no additional edges. [Operation state](../include/fast_io_freestanding_impl/async/basic_async.h) · [Provider publication](../include/fast_io_freestanding_impl/async/observation.h)

For mixed print and format records, the issuer can lend a full window from an already captured leading string directly to a byte-stream destination. If a formatter generates the leading bytes incrementally, the first write borrows its filled window. Only a write that actually suspends requires a second window for independent formatting. Both paths require a destination that accepts split records and returns completions to the same issuer, together with a nonthrowing producer that explicitly permits computation ahead of write completion. Short writes retain the uncommitted suffix. Every later write and the final join wait for the outstanding prefix. A private observer can park its event loop safely between requests. [Value concepts](../include/fast_io_core_impl/concepts/async_value.h) · [Print driver](../include/fast_io_freestanding_impl/async/value_operations.h)

A byte stream can declare an edge from a field's start to its first write, and an edge from that write to another field's start. The generic driver keeps full windows private while the first edge is pending. Once the required field has entered and a prefix is available, the stream can receive even a short prefix before the next field enters. The transport start remains distinct from physical admission and completion. `fmt::print` preserves the identities of both fields through lowering. [Start-order regression](../tests/0042.async/observable_starts.cc)

A mixed record can also reach a nested newline converter before its last field starts. Each encoder and the physical sink must permit separate prefix writes. The encoder's `transcode_output_prefixes_define` proof covers the visible byte sequence, retained partial units, and the prefix a later error can leave visible. Each prefix uses the same codec state. A temporary encoder finishes once after the last span, even when that span is empty. A typed-only child retains partial units across calls. A child accepting the produced byte range directly receives it from the encoder's coroutine. These decorated prefix writes complete before their formatting window is reused. Whole-message sinks and converters without the proof continue to stage the record. [Converter concept](../include/fast_io_core_impl/operations/transcodeimpl/concepts.h) · [Nested short-write regression](../tests/0042.async/transcoded_print_prefix.cc)

For acceptance, hold a provider inside A, observe its start while its result is unavailable, then release or fail it. Repeat with A skipped and with two occurrences of the same provider. Count synchronous and asynchronous primitive calls separately when selecting a file, converter, both or neither. Compare matched synchronous assembly before interpreting asynchronous throughput. Earlier measurements describe their recorded revision and workload. [Dispatch strategies](async-strategy.md) · [Recorded measurements](performance.md)
