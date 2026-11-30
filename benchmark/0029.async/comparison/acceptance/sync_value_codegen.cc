/** @file @brief Stable synchronous entry points for comparing machine code before and after an async value change. */
#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_format.h>
#include <string_view>

extern "C"
{
/** @brief Measures the pre-existing synchronous scalar/string mix on caller-owned memory. */
void sync_memory_print(fast_io::obuffer_view &out,unsigned a,int b) {fast_io::io::print(out,"a=",a," b=",b);}
/** @brief Measures the buffered integral scanner with a repeated writable reference. */
void sync_memory_scan(fast_io::ibuffer_view &in,int &n) {fast_io::io::scan(in,n,n);}
/** @brief Exercises the production overflow and refill code generators of a real buffered descriptor. */
void sync_file_print(fast_io::obuf_file &out,unsigned v) {fast_io::io::println(out,v);}
void sync_file_scan(fast_io::ibuf_file &in,int &v) {fast_io::io::scan(in,v);}
/** @brief Includes existing character conversion and regular-file kernel-copy specializations. */
void sync_transcode(fast_io::obuf_file &out,char const *a,char const *b)
{
	auto trans{fast_io::make_otranscoder(out,fast_io::transcoders::lf_to_crlf{})};
	fast_io::io::print(trans,fast_io::mnp::strvw(a,b));
}
fast_io::uintfpos_t sync_transmit(fast_io::posix_file &in,fast_io::posix_file &out)
{return fast_io::io::transmit(in,out).transmitted;}
/** @brief Exercises the ordinary string-to-integer conversion with no file or async policy. */
unsigned sync_to(char const *p, ::std::size_t n) {return fast_io::to<unsigned>(::std::string_view{p,n});}
/** @brief Exercises the ordinary compile-time format grammar with a dynamic integer field. */
void sync_format(fast_io::obuffer_view &out,int n) {fast_io::fmt::print<"n={:06}">(out,n);}
}
