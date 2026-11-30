/** @file @brief Keeps three public print call sites independently inspectable in optimized assembly. */
#include <fast_io_format.h>
/** @brief Leaves an ordinary scalar literal visible to the compiler-constant print tier. */
extern "C" [[gnu::noinline]] void scalar_literal(int fd)
{
	::fast_io::io::print(::fast_io::async::async(::fast_io::posix_io_observer{fd}), "x=", 123).get();
}
/** @brief Carries a runtime argument into the same formatting and asynchronous submission contract. */
extern "C" [[gnu::noinline]] void scalar_runtime(int fd, unsigned value)
{
	::fast_io::io::print(::fast_io::async::async(::fast_io::posix_io_observer{fd}), "x=", value).get();
}
/** @brief Compiles the structural format grammar then emits the same record. */
extern "C" [[gnu::noinline]] void grammar_literal(int fd)
{
	::fast_io::fmt::print<"x={}">(::fast_io::async::async(::fast_io::posix_io_observer{fd}), 123).get();
}
