#include <span>
#include <fast_io_crypto.h>
#include <fast_io_crypto/cipher/aes.h>
#if defined(__AES__)
template <::std::size_t N>
bool check()
{
	::std::byte key[N]{};
	::std::byte input[48]{};
	for (::std::size_t i{}; i != N; ++i)
	{
		key[i] = static_cast<::std::byte>(i);
	}
	for (::std::size_t i{}; i != 48; ++i)
	{
		input[i] = static_cast<::std::byte>(i * 3 + 1);
	}
	::std::byte soft[48]{}, hard[48]{};
	::fast_io::aes_ctx<N> scalar{key};
	::fast_io::aes<N> encrypt{::std::span<::std::byte const, N>{key}};
	::fast_io::aes<N, true> decrypt{::std::span<::std::byte const, N>{key}};
	scalar.encrypt(input, 3, soft);
	encrypt(input, 3, hard);
	for (::std::size_t i{}; i != 48; ++i)
	{
		if (soft[i] != hard[i])
		{
			return false;
		}
	}
	decrypt(hard, 3, hard);
	for (::std::size_t i{}; i != 48; ++i)
	{
		if (input[i] != hard[i])
		{
			return false;
		}
	}
	return true;
}
int main()
{
	return !check<16>() ? 16 : !check<24>() ? 24
						   : !check<32>()   ? 32
											: 0;
}

#else
int main()
{}
#endif
