#pragma once

namespace fast_io::details
{
template <bool signed_disposition, ::std::integral char_type, ::std::size_t N>
inline constexpr auto create_find_simd_vector_with_unsigned_toggle(char_type value) noexcept
{
	::fast_io::freestanding::array<char_type, N> arr;
	using signed_char_type = ::std::make_signed_t<char_type>;
	using unsigned_char_type = ::std::make_unsigned_t<char_type>;
	constexpr unsigned_char_type signed_min_unsigned_val{
		static_cast<unsigned_char_type>(::std::numeric_limits<signed_char_type>::min())};
	if constexpr (signed_disposition)
	{
		value = static_cast<char_type>(static_cast<unsigned_char_type>(value) + signed_min_unsigned_val);
	}
	for (auto &e : arr)
	{
		e = value;
	}
	return arr;
}

template <char8_t lfch, ::std::integral char_type, ::std::size_t N, bool signed_disposition = false>
inline constexpr ::fast_io::freestanding::array<char_type, N> characters_array_impl{
	create_find_simd_vector_with_unsigned_toggle<signed_disposition, char_type, N>(lfch)};

template <wchar_t lfch, ::std::integral char_type, ::std::size_t N, bool signed_disposition = false>
inline constexpr ::fast_io::freestanding::array<char_type, N> wide_characters_array_impl{
	create_find_simd_vector_with_unsigned_toggle<signed_disposition, char_type, N>(lfch)};

template <typename T>
inline constexpr T create_simd_vector_with_all_masks() noexcept
{
	T t{};
	return ~t;
}

template <::std::size_t vec_size, ::std::integral char_type, typename Func>
	requires(sizeof(char_type) <= vec_size) && (vec_size % sizeof(char_type) == 0)
inline constexpr char_type const *find_simd_common_condition_impl(char_type const *first, char_type const *last,
																  Func func) noexcept
{
	constexpr unsigned N{vec_size / sizeof(char_type)};
	using simd_vector_type = ::fast_io::intrinsics::simd_vector<char_type, N>;
	simd_vector_type simdvec;
	for (; N <= static_cast<::std::size_t>(last - first); first += N)
	{
		simdvec.load(first);
		if (func(simdvec))
		{
			break;
		}
	}
	return first;
}

template <bool findnot, ::std::size_t vec_size, ::std::integral char_type, typename Func>
	requires(sizeof(char_type) <= vec_size) && (vec_size % sizeof(char_type) == 0)
inline constexpr char_type const *find_simd_common_all_impl(char_type const *first, char_type const *last,
															Func func) noexcept
{
	constexpr unsigned N{vec_size / sizeof(char_type)};
	using simd_vector_type = ::fast_io::intrinsics::simd_vector<char_type, N>;
	if constexpr (findnot)
	{
		constexpr simd_vector_type zero_vecs{};
		return find_simd_common_condition_impl<vec_size>(first, last,
														 [&](simd_vector_type const &simdvec) noexcept -> bool { return !is_all_zeros(func(simdvec) == zero_vecs); });
	}
	else
	{
		return find_simd_common_condition_impl<vec_size>(first, last,
														 [&](simd_vector_type const &simdvec) noexcept -> bool { return !is_all_zeros(func(simdvec)); });
	}
}

template <bool findnot, ::std::size_t vec_size, ::std::integral char_type, typename simd_vector_type>
inline constexpr char_type const *find_simd_constant_simd_common_all_impl(char_type const *first, char_type const *last,
																		  simd_vector_type const &charsvec) noexcept
{
	return find_simd_common_condition_impl<vec_size>(first, last,
													 [&](simd_vector_type const &simdvec) noexcept -> bool {
														 if constexpr (findnot)
														 {
															 return !is_all_zeros(simdvec != charsvec);
														 }
														 else
														 {
															 return !is_all_zeros(simdvec == charsvec);
														 }
													 });
}

template <char8_t lfch, bool findnot, ::std::size_t vec_size, ::std::integral char_type>
inline constexpr char_type const *find_simd_constant_simd_common_impl(char_type const *first,
																	  char_type const *last) noexcept
{
	constexpr char_type lfchct{char_literal_v<lfch, ::std::remove_cvref_t<char_type>>};
	constexpr unsigned N{vec_size / sizeof(char_type)};
	using simd_vector_type = ::fast_io::intrinsics::simd_vector<char_type, N>;
	constexpr auto chars_array{
		create_find_simd_vector_with_unsigned_toggle<false, char_type, N>(lfchct)};
#if (__cpp_lib_bit_cast >= 201806L) && !defined(__clang__)
	constexpr simd_vector_type charsvec{::std::bit_cast<simd_vector_type>(chars_array)};
#else
	simd_vector_type charsvec;
	charsvec.load(chars_array.data());
#endif
	return find_simd_constant_simd_common_all_impl<findnot, vec_size>(first, last, charsvec);
}

// Change to architectures when they may have efficient unsigned comparison support. Although i do not know any of them.
inline constexpr bool use_signed_vector_type{true};

template <bool ishtml, bool findnot, ::std::size_t vec_size>
inline constexpr wchar_t const *find_space_simd_common_wide_none_utf_encoding_impl(wchar_t const *first,
																				   wchar_t const *last) noexcept
{
	using char_type = wchar_t;
	using unsigned_char_type = ::std::make_unsigned_t<::std::remove_cvref_t<char_type>>;
	using signed_char_type = ::std::make_unsigned_t<unsigned_char_type>;
	constexpr char_type spacech{L' '};
	constexpr char_type horizontaltab{arithmetic_char_literal_v<u8'\t', char_type>};
	constexpr char_type verticaltab{L'\v'};
	constexpr unsigned N{vec_size / sizeof(char_type)};
	using simd_vector_type = ::fast_io::intrinsics::simd_vector<char_type, N>;
	using unsigned_simd_vector_type = ::fast_io::intrinsics::simd_vector<unsigned_char_type, N>;
	using signed_simd_vector_type = ::fast_io::intrinsics::simd_vector<signed_char_type, N>;
	using decision_simd_vector_type =
		::std::conditional_t<use_signed_vector_type, signed_simd_vector_type, unsigned_simd_vector_type>;

	constexpr char_type five{5};
#if (__cpp_lib_bit_cast >= 201806L) && !defined(__clang__)
	constexpr decision_simd_vector_type fives{::std::bit_cast<decision_simd_vector_type>(
		wide_characters_array_impl<five, char_type, N, use_signed_vector_type>)};
	constexpr decision_simd_vector_type horizontaltabs{::std::bit_cast<decision_simd_vector_type>(
		wide_characters_array_impl<horizontaltab, char_type, N, use_signed_vector_type>)};
#else
	decision_simd_vector_type fives;
	fives.load(wide_characters_array_impl<five, char_type, N, use_signed_vector_type>.data());

	decision_simd_vector_type horizontaltabs;
	horizontaltabs.load(wide_characters_array_impl<horizontaltab, char_type, N, use_signed_vector_type>.data());
#endif
#if (__cpp_lib_bit_cast >= 201806L) && !defined(__clang__)
	constexpr simd_vector_type spaces{
		::std::bit_cast<simd_vector_type>(wide_characters_array_impl<spacech, char_type, N>)};
#else
	simd_vector_type spaces;
	spaces.load(wide_characters_array_impl<spacech, char_type, N>.data());
#endif
	if constexpr (ishtml)
	{
#if (__cpp_lib_bit_cast >= 201806L) && !defined(__clang__)
		constexpr simd_vector_type verticaltabs{
			::std::bit_cast<simd_vector_type>(wide_characters_array_impl<verticaltab, char_type, N>)};
#else

		simd_vector_type verticaltabs;
		verticaltabs.load(wide_characters_array_impl<verticaltab, char_type, N>.data());
#endif
		return find_simd_common_all_impl<findnot, vec_size>(
			first, last,
			[&](simd_vector_type const &simdvec) noexcept {
				if constexpr (::std::same_as<wchar_t, char_type> && wide_is_none_utf_endian)
				{
					simd_vector_type simdvec_reverse{simdvec};
					simdvec_reverse.swap_endian();
					return (spaces == simdvec) ^
						   (static_cast<simd_vector_type>(
								::fast_io::intrinsics::wrap_sub(static_cast<decision_simd_vector_type>(simdvec_reverse), horizontaltabs) < fives) &
							(simdvec != verticaltabs));
				}
				else
				{
					return (spaces == simdvec) ^
						   (static_cast<simd_vector_type>(
								::fast_io::intrinsics::wrap_sub(static_cast<decision_simd_vector_type>(simdvec), horizontaltabs) < fives) &
							(simdvec != verticaltabs));
				}
			});
	}
	else
	{
		return find_simd_common_all_impl<findnot, vec_size>(
			first, last,
			[&](simd_vector_type const &simdvec) noexcept {
				if constexpr (::std::same_as<wchar_t, char_type> && wide_is_none_utf_endian)
				{
					simd_vector_type simdvec_reverse{simdvec};
					simdvec_reverse.swap_endian();
					return (spaces == simdvec) ^
						   (static_cast<simd_vector_type>(
							   ::fast_io::intrinsics::wrap_sub(static_cast<decision_simd_vector_type>(simdvec_reverse), horizontaltabs) < fives));
				}
				else
				{
					return (spaces == simdvec) ^
						   (static_cast<simd_vector_type>(
							   ::fast_io::intrinsics::wrap_sub(static_cast<decision_simd_vector_type>(simdvec), horizontaltabs) < fives));
				}
			});
	}
	return first;
}

template <bool ishtml, bool findnot, ::std::size_t vec_size, ::std::integral char_type>
inline constexpr char_type const *find_space_simd_common_impl(char_type const *first, char_type const *last) noexcept
{
	if constexpr (::std::same_as<char_type, wchar_t> && ::fast_io::details::wide_is_none_utf_endian)
	{
		return find_space_simd_common_wide_none_utf_encoding_impl<ishtml, findnot, vec_size>(first, last);
	}
	else
	{
		using unsigned_char_type = ::std::make_unsigned_t<::std::remove_cvref_t<char_type>>;
		using signed_char_type = ::std::make_signed_t<unsigned_char_type>;
		constexpr char_type spacech{char_literal_v<u8' ', ::std::remove_cvref_t<char_type>>};
		constexpr char_type horizontaltab{char_literal_v<u8'\t', ::std::remove_cvref_t<char_type>>};
		constexpr char_type verticaltab{char_literal_v<u8'\v', ::std::remove_cvref_t<char_type>>};
		constexpr unsigned N{vec_size / sizeof(char_type)};
		using simd_vector_type = ::fast_io::intrinsics::simd_vector<char_type, N>;
		using unsigned_simd_vector_type = ::fast_io::intrinsics::simd_vector<unsigned_char_type, N>;
		using signed_simd_vector_type = ::fast_io::intrinsics::simd_vector<signed_char_type, N>;

		using decision_simd_vector_type =
			::std::conditional_t<use_signed_vector_type, signed_simd_vector_type, unsigned_simd_vector_type>;

#if (__cpp_lib_bit_cast >= 201806L) && !defined(__clang__)
		constexpr simd_vector_type spaces{
			::std::bit_cast<simd_vector_type>(characters_array_impl<spacech, char_type, N>)};
#else
		simd_vector_type spaces;
		spaces.load(characters_array_impl<spacech, char_type, N>.data());
#endif
		if constexpr (is_ebcdic<char_type>)
		{
			/*
			For EBCDIC NL should also get supported.
			ASCII: horizontal tab (0x09, '\t'), EBCDIC:5
			ASCII: vertical tab (0x0b, '\v'), EBCDIC:11
			ASCII: form feed (0x0c, '\f'), EBCDIC:12
			ASCII: carriage return (0x0d, '\r'), EBCDIC:13
			EBCDIC specific: NL:21
			ASCII: line feed (0x0a, '\n'), EBCDIC:37
			ASCII: space (0x20, ' '), EBCDIC:64
			*/
			constexpr char_type three{3};
			constexpr char_type ebcdic_specific_nl{21};
			constexpr char_type linefeed{char_literal_v<u8'\n', ::std::remove_cvref_t<char_type>>};
#if (__cpp_lib_bit_cast >= 201806L) && !defined(__clang__)
			constexpr simd_vector_type ebcdic_specific_nls{
				::std::bit_cast<simd_vector_type>(characters_array_impl<ebcdic_specific_nl, char_type, N>)};
			constexpr simd_vector_type linefeeds{
				::std::bit_cast<simd_vector_type>(characters_array_impl<linefeed, char_type, N>)};
			constexpr simd_vector_type horizontaltabs{
				::std::bit_cast<simd_vector_type>(characters_array_impl<horizontaltab, char_type, N>)};
#else
			simd_vector_type ebcdic_specific_nls, linefeeds, horizontaltabs;

			ebcdic_specific_nls.load(characters_array_impl<ebcdic_specific_nl, char_type, N>.data());
			linefeeds.load(characters_array_impl<linefeed, char_type, N>.data());
			horizontaltabs.load(characters_array_impl<horizontaltab, char_type, N>.data());
#endif

			if constexpr (ishtml)
			{
				constexpr char_type formfeed{char_literal_v<u8'\f', ::std::remove_cvref_t<char_type>>};
				constexpr char_type carriagereturn{char_literal_v<u8'\r', ::std::remove_cvref_t<char_type>>};
#if (__cpp_lib_bit_cast >= 201806L) && !defined(__clang__)
				constexpr simd_vector_type formfeeds{
					::std::bit_cast<simd_vector_type>(characters_array_impl<formfeed, char_type, N>)};
				constexpr simd_vector_type carriagereturns{
					::std::bit_cast<simd_vector_type>(characters_array_impl<carriagereturn, char_type, N>)};
#else
				simd_vector_type formfeeds, carriagereturns;
				formfeeds.load(characters_array_impl<formfeed, char_type, N>.data());
				carriagereturns.load(characters_array_impl<carriagereturn, char_type, N>.data());
#endif
				return find_simd_common_all_impl<findnot, vec_size>(
					first, last,
					[&](simd_vector_type const &simdvec) noexcept {
						return (horizontaltabs == simdvec) ^ (formfeeds == simdvec) ^ (carriagereturns == simdvec) ^
							   (ebcdic_specific_nls == simdvec) ^ (linefeeds == simdvec) ^ (spaces == simdvec);
					});
			}
			else
			{
#if (__cpp_lib_bit_cast >= 201806L) && !defined(__clang__)
				constexpr decision_simd_vector_type threes{::std::bit_cast<decision_simd_vector_type>(
					characters_array_impl<three, char_type, N, use_signed_vector_type>)};
				constexpr decision_simd_vector_type verticaltabs{::std::bit_cast<decision_simd_vector_type>(
					characters_array_impl<verticaltab, char_type, N, use_signed_vector_type>)};
#else
				decision_simd_vector_type threes, verticaltabs;
				threes.load(characters_array_impl<three, char_type, N, use_signed_vector_type>.data());
				verticaltabs.load(characters_array_impl<verticaltab, char_type, N, use_signed_vector_type>.data());
#endif
				return find_simd_common_all_impl<findnot, vec_size>(
					first, last,
					[&](simd_vector_type const &simdvec) noexcept {
						return (horizontaltabs == simdvec) ^
							   static_cast<simd_vector_type>(
								   ::fast_io::intrinsics::wrap_sub(static_cast<decision_simd_vector_type>(simdvec), verticaltabs) < threes) ^
							   (ebcdic_specific_nls == simdvec) ^ (linefeeds == simdvec) ^ (spaces == simdvec);
					});
			}
		}
		else
		{
			// The threshold carries the sign-bit bias for a signed comparison.
			// The subtraction wraps in each lane before that comparison.
			constexpr char_type five{5};
#if (__cpp_lib_bit_cast >= 201806L) && !defined(__clang__)
			constexpr decision_simd_vector_type fives{::std::bit_cast<decision_simd_vector_type>(
				characters_array_impl<five, char_type, N, use_signed_vector_type>)};
			constexpr decision_simd_vector_type horizontaltabs{::std::bit_cast<decision_simd_vector_type>(
				characters_array_impl<horizontaltab, char_type, N, use_signed_vector_type>)};
#else
			decision_simd_vector_type fives;
			fives.load(characters_array_impl<five, char_type, N, use_signed_vector_type>.data());

			decision_simd_vector_type horizontaltabs;
			horizontaltabs.load(characters_array_impl<horizontaltab, char_type, N, use_signed_vector_type>.data());
#endif

			if constexpr (ishtml)
			{
#if (__cpp_lib_bit_cast >= 201806L) && !defined(__clang__)
				constexpr simd_vector_type verticaltabs{
					::std::bit_cast<simd_vector_type>(characters_array_impl<verticaltab, char_type, N>)};
#else

				simd_vector_type verticaltabs;
				verticaltabs.load(characters_array_impl<verticaltab, char_type, N>.data());
#endif
				return find_simd_common_all_impl<findnot, vec_size>(
					first, last,
					[&](simd_vector_type const &simdvec) noexcept {
						return (spaces == simdvec) ^
							   (static_cast<simd_vector_type>(
									::fast_io::intrinsics::wrap_sub(static_cast<decision_simd_vector_type>(simdvec), horizontaltabs) < fives) &
								(simdvec != verticaltabs));
					});
			}
			else
			{
				return find_simd_common_all_impl<findnot, vec_size>(
					first, last,
					[&](simd_vector_type const &simdvec) noexcept {
						return (spaces == simdvec) ^
							   (static_cast<simd_vector_type>(
								   ::fast_io::intrinsics::wrap_sub(static_cast<decision_simd_vector_type>(simdvec), horizontaltabs) < fives));
					});
			}
		}
	}
}

/*
Referenced from musl libc but with extensions of findnot, __builtin_memcpy and C++20 <bit>
https://github.com/bminor/musl/blob/master/src/string/memchr.c
*/
template <bool findnot>
inline constexpr char unsigned const *find_characters_musl(char unsigned const *first, char unsigned const *last,
														   char unsigned ch) noexcept
{
	FAST_IO_IF_NOT_CONSTEVAL
	{
		constexpr ::std::size_t diff{sizeof(::std::size_t)};

		constexpr char unsigned ucharmx{::std::numeric_limits<char unsigned>::max()};
		constexpr ::std::size_t ones{::std::numeric_limits<::std::size_t>::max() / ucharmx};
		constexpr ::std::size_t highs{ones * (ucharmx / 2 + 1)};
		if (first != last && *first != ch)
		{
			for (::std::size_t const constantk{ones * ch}; diff <= static_cast<::std::size_t>(last - first);
				 first += diff)
			{

				::std::size_t x;
#if defined(_MSC_VER) && !defined(__clang__)
				::std::memcpy(__builtin_addressof(x), first, diff);
#else
				__builtin_memcpy(__builtin_addressof(x), first, diff);
#endif
				if constexpr (findnot)
				{
					// Subtracting ones can borrow across bytes. The zero-byte
					// detector answers whether any byte matches, so a whole
					// run of matching bytes requires exact word equality.
					if (x != constantk)
					{
						break;
					}
				}
				else
				{
					x ^= constantk;
					if (((x - ones) & ~x & highs) != 0u)
					{
						break;
					}
				}
			}
		}
	}
	if constexpr (findnot)
	{
		for (; first != last && *first == ch; ++first)
			;
	}
	else
	{
		for (; first != last && *first != ch; ++first)
			;
	}
	return first;
}

template <char8_t lfch, bool findnot, ::std::integral char_type>
inline constexpr char_type const *find_simd_constant_common_cold_impl(char_type const *first,
																	  char_type const *last) noexcept
{
	constexpr char_type lfchct{char_literal_v<lfch, ::std::remove_cvref_t<char_type>>};
	FAST_IO_IF_NOT_CONSTEVAL
	{
		constexpr bool use_builtin_memchr{
#if (__STDC_HOSTED__ == 1 && (!defined(_GLIBCXX_HOSTED) || _GLIBCXX_HOSTED == 1)) && !defined(_LIBCPP_FREESTANDING)
#if defined(__GLIBC__) && defined(__GLIBC_MINOR__)
#if (__GLIBC__ > 2 || (__GLIBC__ == 2 && __GLIBC_MINOR__ >= 26))
			// For glibc >= 2.26, we use glibc's memchr implementation under hosted environment
			!findnot
#endif
#endif
#endif
		};
		if constexpr (use_builtin_memchr &&
					  (sizeof(char_type) == 1 || (sizeof(char_type) == 4 && sizeof(wchar_t) == 4)))
		{
			::std::size_t diff{static_cast<::std::size_t>(last - first)};
			if (diff == 0)
				[[likely]]
			{
				return first;
			}
			void *ret;
			if constexpr (sizeof(char_type) == 1)
			{
				ret = __builtin_memchr(first, lfchct, diff);
			}
			else
			{
				ret = __builtin_wmemchr(first, lfchct, diff);
			}
			if (ret == nullptr)
			{
				return last;
			}
			return reinterpret_cast<char_type const *>(ret);
		}
		else if constexpr (::fast_io::details::optimal_simd_vector_run_with_cpu_instruction_size)
		{
			first = find_simd_constant_simd_common_impl<
				lfch, findnot, ::fast_io::details::optimal_simd_vector_run_with_cpu_instruction_size>(first, last);
		}
		else if constexpr (sizeof(char_type) == 1)
		{
			char unsigned const *firstconstptr{reinterpret_cast<char unsigned const *>(first)};
			return find_characters_musl<findnot>(firstconstptr, reinterpret_cast<char unsigned const *>(last), lfchct) -
				   firstconstptr + first;
		}
	}
	if constexpr (findnot)
	{
		return ::fast_io::freestanding::find_not(first, last, lfchct);
	}
	else
	{
		return ::fast_io::freestanding::find(first, last, lfchct);
	}
}

template <bool secondlevelopt, ::std::integral char_type, typename Pred, typename Func>
inline constexpr char_type const *
find_simd_small_optimization_common_impl(char_type const *first, char_type const *last, Pred pred, Func func) noexcept
{
	constexpr ::std::size_t initialdiffn{::fast_io::details::optimal_simd_vector_run_with_cpu_instruction_size
											 ? ::fast_io::details::optimal_simd_vector_run_with_cpu_instruction_size
											 : (secondlevelopt ? sizeof(::std::size_t) : 0)};
	if constexpr (sizeof(::std::uint_least16_t) < initialdiffn)
	{
		::std::size_t diff{static_cast<::std::size_t>(last - first)};
		if (initialdiffn < diff)
		{
			diff = initialdiffn;
		}
		for (; diff && pred(*first); ++first)
		{
			--diff;
		}
		if (diff)
			[[likely]]
		{
			return first;
		}
	}
	return func(first, last);
}

#if (defined(__aarch64__) || defined(__arm64__)) && defined(__ARM_NEON) && defined(__BYTE_ORDER__) && \
	(__BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__) && defined(__has_builtin) &&                          \
	__has_cpp_attribute(__gnu__::__vector_size__) &&                                                  \
	(__has_builtin(__builtin_neon_vshrn_n_v) || __has_builtin(__builtin_aarch64_shrn_nv8hi_uus)) &&   \
	(__has_builtin(__builtin_neon_vmaxvq_u32) || __has_builtin(__builtin_aarch64_reduc_umax_scal_v4si_uu))
template <bool findnot, ::std::integral char_type>
	requires(sizeof(char_type) == 1u || sizeof(char_type) == 2u || sizeof(char_type) == 4u)
FAST_IO_GNU_ALWAYS_INLINE inline char_type const *
find_simd_constant_armneon_impl(char_type const *first, char_type const *last, char_type needle_val) noexcept
{
	using unit_t = ::std::make_unsigned_t<::std::remove_cvref_t<char_type>>;
	constexpr ::std::size_t lanes{16u / sizeof(char_type)};
	using vec_t [[__gnu__::__vector_size__(16)]] = unit_t;
	using u32x4_t [[__gnu__::__vector_size__(16)]] = unsigned;

	auto const any_nonzero = [](auto const &m) noexcept -> bool {
#if __has_builtin(__builtin_neon_vmaxvq_u32)
		return __builtin_neon_vmaxvq_u32(__builtin_bit_cast(u32x4_t, m)) != 0u;
#else
		return __builtin_aarch64_reduc_umax_scal_v4si_uu(__builtin_bit_cast(u32x4_t, m)) != 0u;
#endif
	};
	auto const nibble_mask = [](auto const &m) noexcept -> ::std::uint_least64_t {
#if __has_builtin(__builtin_neon_vshrn_n_v)
		using i16x8_t [[__gnu__::__vector_size__(16)]] = short;
		auto const narrowed{__builtin_neon_vshrn_n_v(__builtin_bit_cast(i16x8_t, m), 4, 16)};
#else
		using u16x8_t [[__gnu__::__vector_size__(16)]] = unsigned short;
		auto const narrowed{__builtin_aarch64_shrn_nv8hi_uus(__builtin_bit_cast(u16x8_t, m), 4)};
#endif
		return __builtin_bit_cast(::std::uint_least64_t, narrowed);
	};
	auto const lane_from_nibbles = [](::std::uint_least64_t nibbles) noexcept -> ::std::size_t {
		unsigned const byte_idx{static_cast<unsigned>(::std::countr_zero(nibbles)) >> 2u};
		if constexpr (sizeof(char_type) == 1u)
		{
			return byte_idx;
		}
		else
		{
			return byte_idx / sizeof(char_type);
		}
	};
	auto const first_hit_lane = [&](auto const &m) noexcept -> ::std::size_t {
		return lane_from_nibbles(nibble_mask(m));
	};

	::std::size_t const total{static_cast<::std::size_t>(last - first)};
	if (total < lanes)
	{
		if constexpr (findnot)
		{
			for (; first != last && *first == needle_val; ++first)
				;
		}
		else
		{
			for (; first != last && *first != needle_val; ++first)
				;
		}
		return first;
	}

	vec_t needle{};
	needle += static_cast<unit_t>(needle_val);
	auto const cmp16 = [&](char_type const *ptr) noexcept {
		vec_t v;
		__builtin_memcpy(__builtin_addressof(v), ptr, 16u);
		if constexpr (findnot)
		{
			return v != needle;
		}
		else
		{
			return v == needle;
		}
	};

	// Immediate unaligned 16-byte vector probe handles short lines/tokens (<16B) in ~4 cycles, then aligns `first`
	// to a 16-byte boundary so all subsequent 64-byte loop loads are 16B/64B cache-line & page aligned.
	{
		auto const m0{cmp16(first)};
		if (any_nonzero(m0))
		{
			return first + first_hit_lane(m0);
		}
		if constexpr (sizeof(char_type) == 1u)
		{
			auto const aligned_addr{(reinterpret_cast<::std::uintptr_t>(first) + 16u) & ~::std::uintptr_t{15u}};
			first = reinterpret_cast<char_type const *>(aligned_addr);
		}
		else
		{
			first += lanes;
		}
	}

	// 64-byte quad-NEON aligned scan saturates Apple M4's 3x128b L1D load pipes (~25-35 GB/s) and resolves hits
	// in a single parallel 4-pipe `shrn.8b #4` wave instead of 3 serial `umaxv` round-trips.
	constexpr ::std::size_t quad_lanes{lanes * 4u};
	while (static_cast<::std::size_t>(last - first) >= quad_lanes)
	{
		auto const m0{cmp16(first)};
		auto const m1{cmp16(first + lanes)};
		auto const m2{cmp16(first + 2u * lanes)};
		auto const m3{cmp16(first + 3u * lanes)};
		if (any_nonzero((m0 | m1) | (m2 | m3)))
		{
			::std::uint_least64_t const n0{nibble_mask(m0)};
			::std::uint_least64_t const n1{nibble_mask(m1)};
			::std::uint_least64_t const n2{nibble_mask(m2)};
			::std::uint_least64_t const n3{nibble_mask(m3)};
			if (n0 != 0u)
			{
				return first + lane_from_nibbles(n0);
			}
			if (n1 != 0u)
			{
				return first + lanes + lane_from_nibbles(n1);
			}
			if (n2 != 0u)
			{
				return first + 2u * lanes + lane_from_nibbles(n2);
			}
			return first + 3u * lanes + lane_from_nibbles(n3);
		}
		first += quad_lanes;
	}

	while (static_cast<::std::size_t>(last - first) >= lanes)
	{
		auto const m0{cmp16(first)};
		if (any_nonzero(m0))
		{
			return first + first_hit_lane(m0);
		}
		first += lanes;
	}

	// Because total >= lanes, [last - lanes, last) is guaranteed in-bounds! One overlapping 16B tail check finishes.
	if (first != last)
	{
		char_type const *const tail_ptr{last - lanes};
		auto const mt{cmp16(tail_ptr)};
		if (any_nonzero(mt))
		{
			// Note: [tail_ptr, first) was already proved match-free above, so the first hit in mt is >= first!
			return tail_ptr + first_hit_lane(mt);
		}
		return last;
	}
	return last;
}
#endif

template <char8_t lfch, bool findnot, ::std::integral char_type>
inline constexpr char_type const *find_simd_constant_common_impl(char_type const *first, char_type const *last) noexcept
{
#if (defined(__aarch64__) || defined(__arm64__)) && defined(__ARM_NEON) && defined(__BYTE_ORDER__) && \
	(__BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__) && defined(__has_builtin) &&                          \
	__has_cpp_attribute(__gnu__::__vector_size__) &&                                                  \
	(__has_builtin(__builtin_neon_vshrn_n_v) || __has_builtin(__builtin_aarch64_shrn_nv8hi_uus)) &&   \
	(__has_builtin(__builtin_neon_vmaxvq_u32) || __has_builtin(__builtin_aarch64_reduc_umax_scal_v4si_uu))
	FAST_IO_IF_NOT_CONSTEVAL
	{
		if constexpr (sizeof(char_type) == 1u || sizeof(char_type) == 2u || sizeof(char_type) == 4u)
		{
			constexpr char_type lfchct{char_literal_v<lfch, ::std::remove_cvref_t<char_type>>};
			return find_simd_constant_armneon_impl<findnot>(first, last, lfchct);
		}
	}
#endif
	return find_simd_small_optimization_common_impl<false>(
		first, last,
		[](char_type ch) noexcept {
			constexpr char_type lfchct{char_literal_v<lfch, ::std::remove_cvref_t<char_type>>};
			if constexpr (findnot)
			{
				return ch == lfchct;
			}
			else
			{
				return ch != lfchct;
			}
		},
		[](char_type const *first2, char_type const *last2) noexcept { return find_simd_constant_common_cold_impl<lfch, findnot>(first2, last2); });
}

template <bool ishtml, bool findnot, ::std::forward_iterator Iter>
	requires(::std::integral<::std::iter_value_t<Iter>>)
inline constexpr Iter find_space_common_iterator_generic_impl(Iter begin, Iter end)
{
	if constexpr (ishtml)
	{
		if constexpr (findnot)
		{
			for (; begin != end && fast_io::char_category::is_html_whitespace(*begin); ++begin)
				;
		}
		else
		{
			for (; begin != end && !fast_io::char_category::is_html_whitespace(*begin); ++begin)
				;
		}
	}
	else
	{
		if constexpr (findnot)
		{
			for (; begin != end && fast_io::char_category::is_c_space(*begin); ++begin)
				;
		}
		else
		{
			for (; begin != end && !fast_io::char_category::is_c_space(*begin); ++begin)
				;
		}
	}
	return begin;
}

template <bool ishtml, bool findnot, ::std::integral char_type>
inline constexpr char_type const *find_space_common_cold_impl(char_type const *first, char_type const *last) noexcept
{
	FAST_IO_IF_NOT_CONSTEVAL
	{
		if constexpr (::fast_io::details::optimal_simd_vector_run_with_cpu_instruction_size &&
					  (::fast_io::details::is_ascii<char_type> ||
					   (sizeof(char_type) == 1u &&
						::fast_io::details::is_classic_ebcdic<char_type>)))
		{
			first = find_space_simd_common_impl<ishtml, findnot,
												::fast_io::details::optimal_simd_vector_run_with_cpu_instruction_size>(
				first, last);
		}
	}
	return find_space_common_iterator_generic_impl<ishtml, findnot>(first, last);
}

template <bool ishtml, bool findnot, ::std::integral char_type>
inline constexpr char_type const *find_space_common_impl(char_type const *first, char_type const *last) noexcept
{
	return find_simd_small_optimization_common_impl<false>(
		first, last,
		[](char_type ch) noexcept {
			if constexpr (ishtml)
			{
				if constexpr (findnot)
				{
					return fast_io::char_category::is_html_whitespace(ch);
				}
				else
				{
					return !fast_io::char_category::is_html_whitespace(ch);
				}
			}
			else
			{
				if constexpr (findnot)
				{
					return fast_io::char_category::is_c_space(ch);
				}
				else
				{
					return !fast_io::char_category::is_c_space(ch);
				}
			}
		},
		[](char_type const *first2, char_type const *last2) noexcept { return find_space_common_cold_impl<ishtml, findnot>(first2, last2); });
}

template <::std::integral char_type>
inline constexpr char_type const *find_lf_simd_impl(char_type const *first, char_type const *last) noexcept
{
	return find_simd_constant_common_impl<u8'\n', false>(first, last);
}

template <::std::integral char_type>
inline constexpr char_type const *find_none_zero_simd_impl(char_type const *first, char_type const *last) noexcept
{
	FAST_IO_IF_NOT_CONSTEVAL
	{
		if constexpr (sizeof(char_type) == 1u &&
					  ::std::numeric_limits<unsigned char>::digits == 8 &&
					  ::std::numeric_limits<::std::uint_least64_t>::digits == 64)
		{
			if (static_cast<::std::size_t>(last - first) >= sizeof(::std::uint_least64_t))
			{
				::std::uint_least64_t word;
				::fast_io::freestanding::my_memcpy(__builtin_addressof(word), first, sizeof(word));
				constexpr auto zero{static_cast<unsigned char>(char_literal_v<u8'0', char_type>)};
				// Canonical byte order makes the first differing byte the lowest
				// nonzero byte. An all-zero difference proves that the full word is padding.
				auto const diff{::fast_io::little_endian(word) ^ (UINT64_C(0x0101010101010101) * zero)};
				if (diff)
				{
					return first + (static_cast<unsigned>(::std::countr_zero(diff)) >> 3u);
				}
				first += sizeof(word);
			}
		}
	}
	return find_simd_constant_common_impl<u8'0', true>(first, last);
}

template <bool ishtml, bool findnot, ::std::forward_iterator Iter>
	requires(::std::integral<::std::iter_value_t<Iter>>)
inline constexpr Iter find_space_impl(Iter first, Iter last)
{
	using value_type = ::std::iter_value_t<Iter>;
	if constexpr (!::std::is_volatile_v<value_type> && ::std::contiguous_iterator<Iter>)
	{
		if constexpr (::std::same_as<value_type, ::std::remove_cvref_t<value_type> const>)
		{
			return ::fast_io::details::find_space_common_impl<ishtml, findnot>(first, last);
		}
		else if constexpr (::std::is_pointer_v<Iter>)
		{
			::std::remove_cvref_t<value_type> const *first_const_ptr{first};
			return ::fast_io::details::find_space_common_impl<ishtml, findnot>(first_const_ptr, last) -
				   first_const_ptr + first;
		}
		else
		{
			::std::remove_cvref_t<value_type> const *first_const_ptr{::std::to_address(first)};
			return ::fast_io::details::find_space_common_impl<ishtml, findnot>(first_const_ptr,
																			   ::std::to_address(last)) -
				   first_const_ptr + first;
		}
	}
	else
	{
		return find_space_common_iterator_generic_impl<ishtml, findnot>(first, last);
	}
}

template <char8_t lfch, bool findnot, ::std::forward_iterator Iter>
	requires(::std::integral<::std::iter_value_t<Iter>>)
inline constexpr Iter find_ch_impl(Iter first, Iter last)
{
	using value_type = ::std::iter_value_t<Iter>;
	if constexpr (!::std::is_volatile_v<value_type> && ::std::contiguous_iterator<Iter>)
	{
		if constexpr (::std::same_as<value_type, ::std::remove_cvref_t<value_type> const>)
		{
			return ::fast_io::details::find_simd_constant_common_impl<lfch, findnot>(first, last);
		}
		else if constexpr (::std::is_pointer_v<Iter>)
		{
			::std::remove_cvref_t<value_type> const *first_const_ptr{first};
			return ::fast_io::details::find_simd_constant_common_impl<lfch, findnot>(first_const_ptr, last) -
				   first_const_ptr + first;
		}
		else
		{
			::std::remove_cvref_t<value_type> const *first_const_ptr{::std::to_address(first)};
			return ::fast_io::details::find_simd_constant_common_impl<lfch, findnot>(first_const_ptr,
																					 ::std::to_address(last)) -
				   first_const_ptr + first;
		}
	}
	else
	{
		constexpr auto lfchct{char_literal_v<lfch, ::std::remove_cvref_t<value_type>>};
		if constexpr (findnot)
		{
			return ::fast_io::freestanding::find_not(first, last, lfchct);
		}
		else
		{
			return ::fast_io::freestanding::find(first, last, lfchct);
		}
	}
}

} // namespace fast_io::details
