#include <array>
#include <bit>
#include <cstdint>
#include <cstdio>

// This probe uses the compiler's arithmetic types and conversion expression.
// It links each direction alone, so a missing helper cannot hide another pair.
#if defined(FAST_IO_CAST_MATRIX_PROBE_SOFTWARE_BFLOAT16) || defined(FAST_IO_CAST_MATRIX_PROBE_BFLOAT_BRIDGE)
#include <fast_io_unit/binary.h>
#endif

#if defined(FAST_IO_CAST_MATRIX_PROBE_SOFTWARE_BFLOAT16)
using bfloat_type = fast_io::bfloat16;
static_assert(std::same_as<bfloat_type, fast_io::software_bfloat16>);
#else
using bfloat_type = __bf16;
#endif

using decimal32 [[gnu::mode(SD)]] = float;
using decimal64 [[gnu::mode(DD)]] = float;
using decimal128 [[gnu::mode(TD)]] = float;

#if FAST_IO_CAST_MATRIX_PROBE_PAIR == 0
using source_type = decimal32;
using destination_type = bfloat_type;
#elif FAST_IO_CAST_MATRIX_PROBE_PAIR == 1
using source_type = decimal64;
using destination_type = bfloat_type;
#elif FAST_IO_CAST_MATRIX_PROBE_PAIR == 2
using source_type = decimal128;
using destination_type = bfloat_type;
#elif FAST_IO_CAST_MATRIX_PROBE_PAIR == 3
using source_type = bfloat_type;
using destination_type = decimal32;
#elif FAST_IO_CAST_MATRIX_PROBE_PAIR == 4
using source_type = bfloat_type;
using destination_type = decimal64;
#elif FAST_IO_CAST_MATRIX_PROBE_PAIR == 5
using source_type = bfloat_type;
using destination_type = decimal128;
#elif FAST_IO_CAST_MATRIX_PROBE_PAIR == 6
using source_type = bfloat_type;
using destination_type = decimal32;
#endif

[[gnu::noinline]] destination_type convert(source_type value) noexcept
{
#if defined(FAST_IO_CAST_MATRIX_PROBE_BFLOAT_BRIDGE)
	return static_cast<destination_type>(static_cast<fast_io::software_bfloat16>(value));
#elif FAST_IO_CAST_MATRIX_PROBE_PAIR == 6
	// Every finite BF16 value is exactly representable in float.
	volatile float promoted{static_cast<float>(value)};
	return static_cast<destination_type>(promoted);
#else
	return static_cast<destination_type>(value);
#endif
}

constexpr std::size_t byte_index(std::size_t index, std::size_t size) noexcept
{
	return std::endian::native == std::endian::little ? index : size - index - 1u;
}

int main()
{
	std::array<unsigned long long, 2> words{};
	while (std::scanf("%llx %llx", &words[0], &words[1]) == 2)
	{
		std::array<unsigned char, sizeof(source_type)> bytes{};
		for (std::size_t i{}; i != sizeof(source_type); ++i)
		{
			bytes[byte_index(i, bytes.size())] = static_cast<unsigned char>(words[i / 8u] >> ((i % 8u) * 8u));
		}
		auto const input{std::bit_cast<source_type>(bytes)};
		auto const output{std::bit_cast<std::array<unsigned char, sizeof(destination_type)>>(convert(input))};
		words = {};
		for (std::size_t i{}; i != sizeof(destination_type); ++i)
		{
			words[i / 8u] |= static_cast<unsigned long long>(output[byte_index(i, output.size())]) << ((i % 8u) * 8u);
		}
		std::printf("%016llx %016llx\n", words[0], words[1]);
	}
	return std::feof(stdin) ? 0 : 1;
}
