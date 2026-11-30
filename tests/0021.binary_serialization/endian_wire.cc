#include <fast_io_freestanding.h>

namespace
{
/** @brief Checks the published bytes of one integer field and checks independent readback into its native type. */
template <::std::endian Order, unsigned Bits,typename Char,typename U>
constexpr bool field(U value)
{
	auto put{::fast_io::mnp::lebe_put<Order,Bits>(value)};
	Char data[Bits/8u+1u]{};
	for (auto &unit : data) { unit = static_cast<Char>(sizeof(Char) == 1 ? 77 : 0xa55a); }
	data[Bits/8u]=static_cast<Char>(77);
	auto last{print_reserve_define(::fast_io::io_reserve_type<Char,decltype(put)>,data,put)};
	if (last!=data+Bits/8u || *last!=77) { return false; }
	for (unsigned i{};i!=Bits/8u;++i)
	{
		auto j{Order==::std::endian::little ? i : Bits/8u-1u-i};
		auto byte{j>=sizeof(U) ? 0u : static_cast<unsigned>((value>>(8u*j))&255u)};
		if (static_cast<::std::make_unsigned_t<Char>>(data[i])!=byte) { return false; }
	}
	U got{};
	auto get{::fast_io::mnp::lebe_get<Order,Bits>(got)};
	auto tag{::fast_io::io_reserve_type<Char,decltype(get)>};
	if constexpr (::std::same_as<decltype(scan_precise_reserve_define(tag,data,get)),void>)
	{ scan_precise_reserve_define(tag,data,get); }
	else if (scan_precise_reserve_define(tag,data,get)!=::fast_io::parse_code::ok) { return false; }
	return got==value;
}

/** @brief Covers every supported wire width and both one-octet and wide typed streams. */
template <::std::endian O,typename C>
constexpr bool widths(::std::uint_least64_t v)
{
	return field<O,8,C>(static_cast<::std::uint_least8_t>(v)) && field<O,16,C>(static_cast<::std::uint_least16_t>(v)) &&
		field<O,32,C>(static_cast<::std::uint_least32_t>(v)) && field<O,64,C>(v) && field<O,128,C>(v);
}
constexpr ::std::uint_least64_t pattern{0x0102030405060708ull};
static_assert(widths<::std::endian::little,char>(pattern) && widths<::std::endian::big,char16_t>(pattern));
}

/** @brief Forces actual word permutations on the target and checks that a 128-bit overflow preserves its destination. */
int main()
{
	volatile ::std::uint_least64_t input{pattern};
	if (!widths<::std::endian::little,char>(input) || !widths<::std::endian::big,char>(input) ||
		!widths<::std::endian::little,char32_t>(input) || !widths<::std::endian::big,char16_t>(input)) { return 1; }
	::std::uint_least32_t result{7};
	unsigned char wire[16]{1};
	auto get{::fast_io::mnp::be_get<128>(result)};
	auto status{scan_precise_reserve_define(::fast_io::io_reserve_type<unsigned char,decltype(get)>,wire,get)};
	return status==::fast_io::parse_code::invalid && result==7 ? 0 : 2;
}
