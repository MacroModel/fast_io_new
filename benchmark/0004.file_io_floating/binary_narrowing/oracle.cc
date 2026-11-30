#include <fast_io_binary.h>
#include <llvm/ADT/APFloat.h>
#include <llvm/ADT/APInt.h>
#include <llvm/ADT/ArrayRef.h>
#include <cinttypes>
#include <cstdio>
#include <cstdlib>
using namespace fast_io;
using H = software_float16;
using B = software_bfloat16;
using S = software_float32;
using D = software_float64;
using Q = software_float128;
using E = float8_e4m3fn;
using M = float8_e5m2;
std::uint64_t count{}, rng = 0x7523485ac0768d13ULL;
std::uint64_t gen()
{
	rng ^= rng << 13;
	rng ^= rng >> 7;
	rng ^= rng << 17;
	return rng;
}
template <typename T>
constexpr unsigned bits()
{
	if constexpr (details::ofp8_value<T>)
	{
		return 8;
	}
	else
	{
		return details::binary_interchange_layout<T::format>::bits;
	}
}
template <typename T>
auto const &semantics()
{
	if constexpr (std::is_same_v<T, H>)
	{
		return llvm::APFloat::IEEEhalf();
	}
	else if constexpr (std::is_same_v<T, B>)
	{
		return llvm::APFloat::BFloat();
	}
	else if constexpr (std::is_same_v<T, S>)
	{
		return llvm::APFloat::IEEEsingle();
	}
	else if constexpr (std::is_same_v<T, D>)
	{
		return llvm::APFloat::IEEEdouble();
	}
	else if constexpr (std::is_same_v<T, Q>)
	{
		return llvm::APFloat::IEEEquad();
	}
	else if constexpr (std::is_same_v<T, E>)
	{
		return llvm::APFloat::Float8E4M3FN();
	}
	else
	{
		return llvm::APFloat::Float8E5M2();
	}
}
template <typename T>
T decode(binary128_words w)
{
	if constexpr (details::ofp8_value<T>)
	{
		return T::from_bits(static_cast<uint8_t>(w.low));
	}
	else
	{
		return details::binary_interchange_from_words<T>(w);
	}
}
template <typename T>
binary128_words encode(T v)
{
	if constexpr (details::ofp8_value<T>)
	{
		return {v.bits, 0};
	}
	else
	{
		return details::binary_interchange_words(v);
	}
}
template <typename F, typename T>
void sample(F source, llvm::APFloat expected)
{
	if constexpr (std::is_same_v<F, T>)
	{
		return;
	}
	bool loss;
	expected.convert(semantics<T>(), llvm::APFloat::rmNearestTiesToEven, &loss);
	auto ex = expected.bitcastToAPInt();
	binary128_words want{ex.getRawData()[0], bits<T>() == 128u ? ex.getRawData()[1] : 0};
	auto got = encode(static_cast<T>(source));
	if (got.low != want.low || got.high != want.high)
	{
		auto from = encode(source);
		std::printf("conversion of %u-bit %" PRIx64 ":%016" PRIx64 " to %u bits yielded %" PRIx64 ":%016" PRIx64 ", expected %" PRIx64 ":%016" PRIx64 "\n", bits<F>(), from.high, from.low, bits<T>(), got.high, got.low, want.high, want.low);
		std::exit(1);
	}
	++count;
}
template <typename F>
void run(binary128_words raw)
{
	auto value = decode<F>(raw);
	auto input = encode(value);
	uint64_t words[] = {input.low, input.high};
	llvm::APFloat expected(semantics<F>(), llvm::APInt(bits<F>(), llvm::ArrayRef<uint64_t>(words, bits<F>() == 128u ? 2u : 1u)));
	sample<F, H>(value, expected);
	sample<F, B>(value, expected);
	sample<F, S>(value, expected);
	sample<F, D>(value, expected);
	sample<F, Q>(value, expected);
	sample<F, E>(value, expected);
	sample<F, M>(value, expected);
}
int main()
{
	for (unsigned i{}; i != 256; ++i)
	{
		run<E>({i, 0});
		run<M>({i, 0});
	}
	for (unsigned i{}; i != 65536; ++i)
	{
		run<H>({i, 0});
		run<B>({i, 0});
	}
	for (unsigned i{}; i != 16384; ++i)
	{
		auto lo = gen(), hi = gen();
		run<S>({lo, 0});
		run<D>({lo, 0});
		run<Q>({lo, hi});
		run<Q>({lo, (hi & 0x8000ffffffffffffULL) | (static_cast<uint64_t>(0x3fffu - 160u + i % 320u) << 48u)});
	}
	for (auto hi : {0ULL, 0x8000000000000000ULL, 0x0001000000000000ULL, 0x7ffeffffffffffffULL, 0x7fff000000000000ULL, 0xffff000000000000ULL, 0x7fff400000000000ULL, 0xffff800000000000ULL, 0x7fff800000000000ULL, 0x3fff002000000000ULL})
	{
		for (auto lo : {0ULL, 1ULL, 0xffffffffffffffffULL})
		{
			run<Q>({lo, hi});
		}
	}
	std::printf("%" PRIu64 " LLVM APFloat conversions matched\n", count);
}
