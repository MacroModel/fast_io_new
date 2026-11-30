#define FAST_IO_NO_WARNING_DEPRECATED_CRYPTO_ALGOS
#include <fast_io_crypto/primitives.h>

/** @brief Hashes full blocks starting at every byte alignment, including after a buffered update. */
int main()
{
	alignas(64) ::std::byte bytes[192]{};
	volatile unsigned zero_octet{0x30u};
	for (auto &value : bytes)
	{
		value = static_cast<::std::byte>(zero_octet);
	}
	constexpr unsigned char expected[]{
		0x10, 0xea, 0xb6, 0x00, 0x8d, 0x56, 0x42, 0xcf,
		0x42, 0xab, 0xd2, 0xaa, 0x41, 0xf8, 0x47, 0xcb};
	for (::std::size_t align{}; align < 64; ++align)
	{
		for (::std::size_t split{}; split < 64; ++split)
		{
			auto const first{bytes + align};
			::fast_io::md5_context md;
			md.update(first, first + split);
			md.update(first + split, first + 64);
			md.do_final();
			::std::byte digest[16]{};
			md.digest_to_byte_ptr(digest);
			for (::std::size_t i{}; i < 16; ++i)
			{
				if (::std::to_integer<unsigned char>(digest[i]) != expected[i])
				{
					return 1;
				}
			}
		}
	}
	return 0;
}
