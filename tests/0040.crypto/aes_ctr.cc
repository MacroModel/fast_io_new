/** @file @brief Checks the public bounded CTR engine against NIST SP 800-38A F.5.5 at every split point. */
#include <fast_io_crypto.h>

namespace
{
/** @brief Converts published, fixed-length hexadecimal vectors to their exact bytes at translation time. */
template <::std::size_t N>
consteval auto hex(char const (&value)[N])
{
	::fast_io::freestanding::array<::std::byte, (N - 1) / 2> bytes{};
	auto digit = [](char c) { return static_cast<unsigned>(c <= '9' ? c - '0' : c - 'a' + 10); };
	for (::std::size_t i{}; i != bytes.size(); ++i)
	{
		bytes[i] = static_cast<::std::byte>((digit(value[2 * i]) << 4) | digit(value[2 * i + 1]));
	}
	return bytes;
}
inline constexpr auto key{hex("603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4")};
inline constexpr auto iv{hex("f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff")};
inline constexpr auto plain{hex("6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e51"
							   "30c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710")};
inline constexpr auto encrypted{hex("601ec313775789a5b7a7f504bbf3d228f443e3ca4d62b59aca84e990cacaf5c5"
								   "2b0930daa23de94ce87017ba2d84988ddfc9c58db67aada613c2dd08457941a6")};

/** @brief Independently bounds source and destination, then decrypts the resulting wire bytes in place. */
constexpr bool split_test(::std::size_t split)
{
	::std::byte k[32]{}, initial[16]{}, result[64]{};
	for (::std::size_t i{}; i != 32; ++i) { k[i] = key[i]; }
	for (::std::size_t i{}; i != 16; ++i) { initial[i] = iv[i]; }
	::fast_io::transcoders::aes_ctr enc{k, initial}, dec{k, initial};
	auto head{transcode_process_define(enc, plain.data(), plain.data() + 64, result, result + split)};
	if (head.from_next != plain.data() + split || head.to_next != result + split ||
		head.status != (split == 64 ? ::fast_io::transcode_step_status::need_input : ::fast_io::transcode_step_status::need_output))
	{ return false; }
	enc.transform(head.from_next, 64 - split, head.to_next);
	for (::std::size_t i{}; i != 64; ++i) { if (encrypted[i] != result[i]) { return false; } }
	dec.transform(result, split, result);
	dec.transform(result + split, 64 - split, result + split);
	for (::std::size_t i{}; i != 64; ++i) { if (plain[i] != result[i]) { return false; } }
	return transcode_finish_define(dec, result, result).to_next == result;
}
static_assert(::fast_io::transcoder<::fast_io::transcoders::aes_ctr<32>>);
static_assert(split_test(17));
} // namespace

/** @brief Covers an empty call, every partial-block offset, a complete four-block group and counter carry. */
int main()
{
	for (::std::size_t i{}; i != 65; ++i) { if (!split_test(i)) { return 1; } }
	return 0;
}
