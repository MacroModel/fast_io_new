/** @file @brief Isolates validating UTF and Latin-1 conversion loops for native assembly and hardware-counter attribution. */
#include <fast_io_encoding.h>
#include <simdutf.h>
#include <algorithm>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <random>
#include <span>
#include <string_view>
#include <vector>

namespace
{
using byte = ::std::byte;
using enc = ::fast_io::text_encoding;

/** @brief Returns a byte span without changing the range or the alignment of its owned typed storage. */
template <typename T>
auto bytes(::std::vector<T> const &v)
{
	return ::std::span<byte const>{reinterpret_cast<byte const *>(v.data()),v.size()*sizeof(T)};
}

/** @brief Runs the selected complete conversion repeatedly after constructing both the input and its independent oracle. */
template <enc From,enc To,typename Reference>
void measure(bool library,unsigned repetitions,::std::span<byte const> input,::std::span<byte const> expected,Reference reference)
{
	::std::vector<byte> dst(expected.size()+16u,byte{0xa5});
	if (library)
	{
		for (unsigned i{};i!=repetitions;++i)
		{
			asm volatile("":::"memory");
			auto engine{::fast_io::details::wire_conversion<From,To>()};
			auto r{transcode_process_define(engine,input.data(),input.data()+input.size(),dst.data(),dst.data()+expected.size())};
			if (r.from_next!=input.data()+input.size() || r.to_next!=dst.data()+expected.size()) ::std::abort();
		}
	}
	else
	{
		for (unsigned i{};i!=repetitions;++i)
		{
			asm volatile("":::"memory");
			auto r{reference(reinterpret_cast<char *>(dst.data()))};
			if (r.error!=simdutf::SUCCESS || r.count!=expected.size()) ::std::abort();
		}
	}
	if (!::std::equal(expected.begin(),expected.end(),dst.begin()) || dst[expected.size()]!=byte{0xa5}) ::std::abort();
	::std::printf("%u complete packets of %zu input bytes and %zu output bytes\n",repetitions,input.size(),expected.size());
}

/** @brief Constructs the same mixed 64-scalar UTF-16 packet used by the full conversion matrix. */
void measured_utf(bool library,unsigned repetitions)
{
	constexpr char32_t values[]{0x41,0x3d,0x37,0x20,0x6c49,0x5b57,0x20,0xe9,0x1f642,0x0a};
	::std::mt19937 random{203194007u};
	::std::array<char32_t,64> points{};
	for (auto &v:points) v=values[random()%10u];
	::std::vector<char16_t> source(points.size()*2u);
	auto n{simdutf::convert_utf32_to_utf16(points.data(),points.size(),source.data())};
	source.resize(n);
	::std::vector<char> expected(4u*points.size());
	expected.resize(simdutf::convert_utf32_to_utf8(points.data(),points.size(),expected.data()));
	auto ref=[&](char *out) {return simdutf::convert_utf16_to_utf8_with_errors(source.data(),source.size(),out);};
	constexpr enc native{::std::endian::native==::std::endian::little ? enc::utf16le : enc::utf16be};
	measure<native,enc::utf8>(library,repetitions,bytes(source),bytes(expected),ref);
}

/** @brief Constructs uniform two-byte or mixed ASCII/two-byte UTF-8 and checks every resulting Latin-1 byte. */
void measured_latin(bool library,unsigned repetitions,bool mixed)
{
	::std::vector<char> expected(65536u);
	for (unsigned i{};i!=expected.size();++i)
		expected[i]=static_cast<char>(mixed ? ((i*1103515245u)>>17u)%256u : 128u+i%128u);
	::std::vector<char> source(expected.size()*2u);
	source.resize(simdutf::convert_latin1_to_utf8(expected.data(),expected.size(),source.data()));
	auto ref=[&](char *out) {return simdutf::convert_utf8_to_latin1_with_errors(source.data(),source.size(),out);};
	measure<enc::utf8,enc::latin1>(library,repetitions,bytes(source),bytes(expected),ref);
}
}

/** @brief Selects a simdutf ISA, provider, packet and positive number of conversions before starting its hot loop. */
int main(int argc,char **argv)
{
	if (argc!=5) return 2;
	auto isa{simdutf::get_available_implementations()[argv[1]]};
	if (!isa || !isa->supported_by_runtime_system()) return 3;
	simdutf::get_active_implementation()=isa;
	::std::string_view who{argv[2]},op{argv[3]};
	unsigned n{static_cast<unsigned>(::std::strtoul(argv[4],nullptr,10))};
	if (!n || (who!="fast_io" && who!="simdutf")) return 2;
	if (op=="utf16-8") measured_utf(who=="fast_io",n);
	else if (op=="latin-high" || op=="latin-mixed") measured_latin(who=="fast_io",n,op=="latin-mixed");
	else return 2;
}
