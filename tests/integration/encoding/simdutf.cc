/** @file @brief Differential checks of bounded wide-input UTF conversion and Latin-1 against simdutf. */
#include <fast_io_unit/encoding.h>
#include <simdutf.h>
#include <array>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

namespace
{
namespace cv = ::fast_io::details::codecvt;
using code = cv::unicode_status;
using encoding = ::fast_io::text_encoding;
constexpr auto native{::fast_io::encoding_scheme::utf};

/** @brief Preserves the failing call site independently of NDEBUG. */
void check(bool okay,int line)
{
	if (!okay) { ::std::fprintf(stderr,"differential check at %d\n",line); ::std::abort(); }
}
#define VERIFY(x) check((x),__LINE__)

/** @brief Gets the native-width source length for a single scalar. */
template <typename Unit>
unsigned units(unsigned cp)
{
	if constexpr (sizeof(Unit)==1) return 1u+(cp>=128u)+(cp>=2048u)+(cp>=65536u);
	if constexpr (sizeof(Unit)==2) return 1u+(cp>=65536u);
	return 1u;
}

/** @brief Compares both bounded restart cursors, the exact output prefix and untouched tail sentinels. */
template <typename From>
void bounded(::std::vector<From> const &input,::std::vector<char32_t> const &scalars,
	::std::vector<char> const &expected,::std::size_t room)
{
	auto const canary{static_cast<char>(0xabu)};
	::std::vector<char> out(expected.size()+16u,canary);
	auto result{cv::unicode_convert<native,native,false>(input.data(),input.data()+input.size(),out.data(),room)};
	::std::size_t consumed{},written{};
	for (auto cp:scalars)
	{
		auto width{units<char>(cp)};
		if (width>room-written) break;
		written+=width;
		consumed+=units<From>(cp);
	}
	VERIFY(result.status==(consumed==input.size() ? code::complete : code::output_full));
	VERIFY(result.input==input.data()+consumed && result.output==out.data()+written);
	if (written && ::std::memcmp(out.data(),expected.data(),written))
	{
		// Distinguish a platform oracle discrepancy from an incorrect library byte at the first differing scalar.
		::std::size_t pos{};
		while (out[pos]==expected[pos]) ++pos;
		::std::size_t begin{};
		for (auto cp:scalars)
		{
			auto width{units<char>(cp)};
			if (pos<begin+width)
			{
				auto const index{static_cast<unsigned>(pos-begin)};
				unsigned scalar_byte{width==1 ? static_cast<unsigned>(cp) : index==0 ?
					((0xffu<<(8u-width))&255u)|(static_cast<unsigned>(cp)>>(6u*(width-1u))) :
					0x80u|((static_cast<unsigned>(cp)>>(6u*(width-1u-index)))&63u)};
				::std::fprintf(stderr,"UTF%zu source, scalar U+%x, byte %zu, scalar=%02x own=%02x simdutf=%02x\n",
					sizeof(From)*8u,static_cast<unsigned>(cp),pos,scalar_byte,static_cast<unsigned char>(out[pos]),
					static_cast<unsigned char>(expected[pos]));
				break;
			}
			begin+=width;
		}
		VERIFY(false);
	}
	for (auto i{written}; i!=out.size(); ++i) VERIFY(out[i]==canary);
}

/** @brief Checks a bounded UTF-32 to UTF-16 conversion against a validated reference spelling. */
template <bool Replace = false>
void bounded_utf16(::std::vector<char32_t> const &input, ::std::vector<char16_t> const &expected, ::std::size_t room)
{
	constexpr char16_t sentinel{0xabu};
	::std::vector<char16_t> actual(expected.size() + 16u, sentinel);
	auto result{cv::unicode_convert<native, native, Replace>(input.data(), input.data() + input.size(), actual.data(), room)};
	::std::size_t written{}, consumed{};
	for (auto cp : input)
	{
		auto width{units<char16_t>(cp > 0x10ffffu || (cp >= 0xd800u && cp <= 0xdfffu) ? 0xfffdu : cp)};
		if (width > room - written)
		{
			break;
		}
		written += width;
		++consumed;
	}
	VERIFY(result.status == (consumed == input.size() ? code::complete : code::output_full));
	VERIFY(result.input == input.data() + consumed && result.output == actual.data() + written);
	VERIFY(!written || !::std::memcmp(actual.data(), expected.data(), written * sizeof(char16_t)));
	for (auto i{written}; i != actual.size(); ++i)
	{
		VERIFY(actual[i] == sentinel);
	}
}

/** @brief Checks each malformed UTF-32 lane and resumes replacement without changing UTF-16 capacity rules. */
void invalid_utf16_output()
{
	for (unsigned size : {16u, 17u, 31u, 32u, 64u, 65u, 127u, 128u})
	{
		::std::vector<char32_t> input(size), repaired(size);
		for (unsigned i{}; i != size; ++i)
		{
			input[i] = (i % 4u) == 3u ? 0x10042u : 0x4e00u + i;
		}
		::std::vector<char16_t> reference(2u * size), actual(reference.size(), 0xabcdu);
		auto room{size + size / 2u};
		for (unsigned lane{}; lane != size; ++lane)
		{
			auto original{input[lane]};
			for (char32_t invalid_unit : {0xd800u, 0xdfffu, 0x110000u, 0xffffffffu})
			{
				input[lane] = invalid_unit;
				auto invalid{simdutf::convert_utf32_to_utf16_with_errors(input.data(), size, reference.data())};
				VERIFY(invalid.error != simdutf::SUCCESS && invalid.count == lane);
				auto prefix{simdutf::convert_utf32_to_utf16(input.data(), lane, reference.data())};
				for (auto &unit : actual)
				{
					unit = 0xabcdu;
				}
				auto result{cv::unicode_convert<native, native, false>(input.data(), input.data() + size, actual.data(), room)};
				VERIFY(result.status == code::invalid && result.input == input.data() + lane && result.output == actual.data() + prefix);
				VERIFY(!prefix || !::std::memcmp(actual.data(), reference.data(), prefix * sizeof(char16_t)));
				for (auto i{prefix}; i != actual.size(); ++i)
				{
					VERIFY(actual[i] == 0xabcdu);
				}
				repaired = input;
				repaired[lane] = 0xfffdu;
				auto written{simdutf::convert_utf32_to_utf16(repaired.data(), repaired.size(), reference.data())};
				VERIFY(written && written <= room);
				bounded_utf16<true>(input, reference, room);
				bounded_utf16<true>(input, reference, written - 1u);
			}
			input[lane] = original;
		}
	}
}

/** @brief Compares early error positions at all locations around the short-packet and vector boundaries. */
void invalid()
{
	for (unsigned n:{4u,7u,8u,15u,16u,31u,32u,64u,95u,96u,97u})
	{
		::std::vector<char32_t> wide(n,0x80);
		::std::vector<char16_t> half(n,u'x');
		::std::vector<char> reference(n*4u),actual(n*4u);
		for (unsigned i{}; i!=n; ++i)
		{
			for (char32_t invalid_word:{char32_t(0xd800u),char32_t(0xdfffu),char32_t(0x110000u),char32_t(0xffffffffu)})
			{
				wide[i]=invalid_word;
				auto ref{simdutf::convert_utf32_to_utf8_with_errors(wide.data(),n,reference.data())};
				auto own{cv::unicode_convert<native,native,false>(wide.data(),wide.data()+n,actual.data(),actual.size())};
				VERIFY(ref.error!=simdutf::SUCCESS && own.status==code::invalid && own.input==wide.data()+ref.count);
				wide[i]=0x80;
			}
			for (char16_t bad:{char16_t(0xd800u),char16_t(0xdc00u)})
			{
				half[i]=bad;
				auto ref{simdutf::convert_utf16_to_utf8_with_errors(half.data(),n,reference.data())};
				auto own{cv::unicode_convert<native,native,false>(half.data(),half.data()+n,actual.data(),actual.size())};
				VERIFY(ref.error!=simdutf::SUCCESS && own.status!=code::complete && own.input==half.data()+ref.count);
				half[i]=u'x';
			}
		}
	}
}

/** @brief Compares the strict wide-input paths with simdutf using its complete valid UTF-8 and UTF-16 reference spellings. */
void compare(::std::vector<char32_t> const &points,unsigned seed)
{
	::std::vector<char> utf8(points.size()*4u);
	auto u8{simdutf::convert_utf32_to_utf8_with_errors(points.data(),points.size(),utf8.data())};
	VERIFY(u8.error==simdutf::SUCCESS);
	utf8.resize(u8.count);
	::std::vector<char16_t> utf16(points.size()*2u);
	auto u16{simdutf::convert_utf32_to_utf16_with_errors(points.data(),points.size(),utf16.data())};
	VERIFY(u16.error==simdutf::SUCCESS);
	utf16.resize(u16.count);
	bounded_utf16(points, utf16, utf16.size());
	bounded_utf16(points, utf16, seed % (utf16.size() + 1u));
	for (auto room:{utf8.size(),static_cast<::std::size_t>(seed%(utf8.size()+1u))})
	{
		bounded(points,points,utf8,room);
		bounded(utf16,points,utf8,room);
	}
}

/** @brief Checks one byte-ordered Latin-1 operation against a separately encoded simdutf buffer. */
template <encoding From,encoding To>
void latin_check(::std::byte const *source,::std::size_t n,::std::byte const *expected,::std::size_t bytes)
{
	auto engine{::fast_io::details::wire_conversion<From,To>()};
	::std::vector<::std::byte> result(bytes+8u,::std::byte{0xed});
	auto step{transcode_process_define(engine,source,source+n,result.data(),result.data()+bytes)};
	VERIFY(step.from_next==source+n && step.to_next==result.data()+bytes);
	VERIFY(!::std::memcmp(result.data(),expected,bytes));
	for (auto i{bytes}; i!=result.size(); ++i) VERIFY(result[i]==::std::byte{0xed});
}

/** @brief Checks all byte values in both directions of the Latin-1 UTF-8, UTF-16 and UTF-32 adapters. */
void latin()
{
	::std::array<char,513> input{};
	for (unsigned i{}; i!=input.size(); ++i) input[i]=static_cast<char>(i);
	auto src{reinterpret_cast<::std::byte const *>(input.data())};
	auto verify=[&]<encoding E>(auto const &reference,::std::size_t count){
		auto data{reinterpret_cast<::std::byte const *>(reference.data())};
		auto bytes{count*sizeof(reference[0])};
		latin_check<encoding::latin1,E>(src,input.size(),data,bytes);
		latin_check<E,encoding::latin1>(data,bytes,src,input.size());
	};
	::std::array<char,1026> utf8{};
	verify.template operator()<encoding::utf8>(utf8,simdutf::convert_latin1_to_utf8(input.data(),input.size(),utf8.data()));
	::std::array<char16_t,513> utf16{};
	verify.template operator()<encoding::utf16le>(utf16,simdutf::convert_latin1_to_utf16le(input.data(),input.size(),utf16.data()));
	verify.template operator()<encoding::utf16be>(utf16,simdutf::convert_latin1_to_utf16be(input.data(),input.size(),utf16.data()));
	::std::array<char32_t,513> utf32{};
	verify.template operator()<encoding::utf32>(utf32,simdutf::convert_latin1_to_utf32(input.data(),input.size(),utf32.data()));
}

/** @brief Requires the conversion to preserve every destination byte past its reported cursor, including inside its offered span. */
template <encoding From,encoding To>
void latin_partial(::std::vector<char> const &input,::std::vector<char> const &expected,::std::size_t room)
{
	auto source{reinterpret_cast<::std::byte const *>(input.data())};
	::std::vector<::std::byte> destination(expected.size()+16u,::std::byte{0xef});
	auto engine{::fast_io::details::wire_conversion<From,To>()};
	auto r{transcode_process_define(engine,source,source+input.size(),destination.data(),destination.data()+room)};
	VERIFY(r.from_next>=source && r.from_next<=source+input.size());
	VERIFY(r.to_next>=destination.data() && r.to_next<=destination.data()+room);
	auto produced{static_cast<::std::size_t>(r.to_next-destination.data())};
	VERIFY(produced<=expected.size() && !::std::memcmp(destination.data(),expected.data(),produced));
	for (auto p=r.to_next;p!=destination.data()+destination.size();++p) VERIFY(*p==::std::byte{0xef});
}

/** @brief Moves a mixed-width Latin-1 block across every packing phase and every destination boundary. */
void latin_boundaries()
{
	for (unsigned size:{15u,16u,17u,31u,32u,33u,63u,64u,65u,129u})
	{
		for (unsigned shift{};shift!=8u;++shift)
		{
			::std::vector<char> plain(size),utf8(2u*size);
			for (unsigned i{};i!=size;++i)
				plain[i]=static_cast<char>((i+shift)%5u==0u ? 0x99u : 0x40u);
			utf8.resize(simdutf::convert_latin1_to_utf8(plain.data(),size,utf8.data()));
			for (::std::size_t n{};n<=utf8.size()+4u;++n) latin_partial<encoding::latin1,encoding::utf8>(plain,utf8,n);
			for (::std::size_t n{};n<=plain.size()+4u;++n) latin_partial<encoding::utf8,encoding::latin1>(utf8,plain,n);
		}
	}
}

/** @brief Differentially checks random Latin-1 spelling, output limits and an invalid byte in each packet. */
void random_latin(unsigned seed)
{
	::std::vector<char> plain(1u+(seed>>16u)%129u),utf8(2u*plain.size());
	for (auto &c:plain) { seed=1664525u*seed+1013904223u; c=static_cast<char>(seed>>24u); }
	utf8.resize(simdutf::convert_latin1_to_utf8(plain.data(),plain.size(),utf8.data()));
	latin_partial<encoding::latin1,encoding::utf8>(plain,utf8,seed%(utf8.size()+1u));
	latin_partial<encoding::utf8,encoding::latin1>(utf8,plain,seed%(plain.size()+1u));
	utf8[(seed>>8u)%utf8.size()]=static_cast<char>(0xffu);
	::std::vector<char> expected(utf8.size());
	auto bad{simdutf::convert_utf8_to_latin1_with_errors(utf8.data(),utf8.size(),expected.data())};
	VERIFY(bad.error!=simdutf::SUCCESS);
	auto p{reinterpret_cast<::std::byte const *>(utf8.data())};
	auto q{reinterpret_cast<::std::byte *>(expected.data())};
	auto engine{::fast_io::details::wire_conversion<encoding::utf8,encoding::latin1>()};
	bool rejected{};
	try
	{
		auto step{transcode_process_define(engine,p,p+utf8.size(),q,q+expected.size())};
		(void)transcode_finish_define(engine,step.to_next,q+expected.size());
	}
	catch (::fast_io::error) { rejected=true; }
	VERIFY(rejected);
}
}

/** @brief Checks every Unicode scalar once and then varies bounded conversion packets for the requested duration. */
int main(int argc,char **argv)
{
	unsigned target{argc>1?static_cast<unsigned>(::std::strtoul(argv[1],nullptr,10)):1024u};
	unsigned seconds{argc>2?static_cast<unsigned>(::std::strtoul(argv[2],nullptr,10)):0u};
	unsigned seed{argc>3?static_cast<unsigned>(::std::strtoul(argv[3],nullptr,10)):6731u};
	if (auto name{::std::getenv("SIMDUTF_FORCE")})
	{
		auto implementation{simdutf::get_available_implementations()[name]};
		VERIFY(implementation && implementation->supported_by_runtime_system());
		simdutf::get_active_implementation()=implementation;
	}
	latin();
	latin_boundaries();
	invalid();
	invalid_utf16_output();
	::std::vector<char32_t> points;
	for (char32_t cp{}; cp<0x110000u; ++cp) if (cp<0xd800u || cp>0xdfffu) points.push_back(cp);
	compare(points,seed);
	constexpr char32_t corpus[]{0u,0x41u,0x7fu,0x80u,0x7ffu,0x800u,0xd7ffu,0xe000u,0xffffu,0x10000u,0x10123u,0x10ffffu};
	auto start{::std::chrono::steady_clock::now()};
	::std::uint_least64_t n{};
	do
	{
		seed=1664525u*seed+1013904223u;
		points.resize(1u+(seed>>8u)%129u);
		for (auto &cp:points){seed=1664525u*seed+1013904223u;cp=corpus[(seed>>8u)%12u];}
		compare(points,seed);
		if ((n&63u)==0u) random_latin(seed);
		++n;
	} while (n<target || ::std::chrono::steady_clock::now()-start<::std::chrono::seconds(seconds));
	auto name{simdutf::get_active_implementation()->name()};
	::std::printf("%.*s, 1112064 Unicode scalars, 8 Latin directions, %llu random UTF packets, %llu random Latin packets\n",
		static_cast<int>(name.size()),name.data(),static_cast<unsigned long long>(n),static_cast<unsigned long long>((n+63u)/64u));
}
