#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>

#include <fast_io.h>

namespace
{

// A nonnumeric leaf with a fixed 5-byte spelling and an internal-shift of 1,
// so `internal` padding is observable (fill goes after the first byte).
struct text_token
{
};

constexpr std::string_view kToken{"@leaf"};

inline constexpr std::size_t
print_reserve_size(::fast_io::io_reserve_type_t<char, text_token>) noexcept
{
	return kToken.size();
}

inline constexpr char *
print_reserve_define(::fast_io::io_reserve_type_t<char, text_token>, char *iter, text_token) noexcept
{
	std::copy_n(kToken.data(), kToken.size(), iter);
	return iter + kToken.size();
}

inline constexpr std::size_t
print_define_internal_shift(::fast_io::io_reserve_type_t<char, text_token>, text_token) noexcept
{
	return 1u;
}

enum class pl { left, middle, right, internal };

[[noreturn]] inline void fail(std::string_view got, std::string_view exp)
{
	std::fprintf(stderr, "MISMATCH got=[%.*s] exp=[%.*s]\n", (int)got.size(), got.data(),
				 (int)exp.size(), exp.data());
	std::fflush(stderr);
	__builtin_trap();
}

inline void require(bool c, std::string_view got, std::string_view exp)
{
	if (!c)
	{
		fail(got, exp);
	}
}

// Reference padding for a text_token child (reports internal-shift 1, so
// internal = first byte + fill + rest).
template <pl P, char F>
inline std::string ref_token(std::size_t width)
{
	constexpr std::size_t cs = kToken.size();
	if (width <= cs)
	{
		return std::string(kToken.data(), kToken.size());
	}
	std::size_t const pad = width - cs;
	std::string r;
	switch (P)
	{
	case pl::left:
		r.append(kToken.data(), kToken.size());
		r.append(pad, F);
		break;
	case pl::right:
		r.append(pad, F);
		r.append(kToken.data(), kToken.size());
		break;
	case pl::middle:
	{
		std::size_t const l = pad >> 1u;
		r.append(l, F);
		r.append(kToken.data(), kToken.size());
		r.append(pad - l, F);
		break;
	}
	case pl::internal:
		r.push_back(kToken.front());
		r.append(pad, F);
		r.append(kToken.data() + 1, kToken.size() - 1);
		break;
	}
	return r;
}

void test_width_combos()
{
	std::size_t count = 0;
	text_token tok;
	std::string_view sv{"@leaf"};
	std::size_t const widths[] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20, 25, 50, 100};
	auto check = [&](auto mnp, std::string const &exp)
	{
		std::string got = ::fast_io::concat_std(mnp);
		require(got == exp, got, exp);
		++count;
	};
#define WCHK(F)                                                                                    \
	do                                                                                             \
	{                                                                                              \
		for (std::size_t w : widths)                                                               \
		{                                                                                          \
			check(::fast_io::mnp::left(tok, w, F), ref_token<pl::left, F>(w));                     \
			check(::fast_io::mnp::right(tok, w, F), ref_token<pl::right, F>(w));                   \
			check(::fast_io::mnp::middle(tok, w, F), ref_token<pl::middle, F>(w));                 \
			check(::fast_io::mnp::internal(tok, w, F), ref_token<pl::internal, F>(w));             \
		}                                                                                          \
	} while (0)
	WCHK(' ');
	WCHK('.');
	WCHK('0');
	WCHK('*');
	WCHK('~');
	#undef WCHK
	// string_view child has no internal shift, so internal falls back to right.
	for (std::size_t w : widths)
	{
		std::string e;
		if (w > sv.size())
		{
			e.append(w - sv.size(), ' ');
		}
		e.append(sv.data(), sv.size());
		check(::fast_io::mnp::internal(sv, w, ' '), e);
	}
	printf("  [A] width combos: %zu cases\n", count);
}

// ===========================================================================
// Section B: cond x arms x predicate x nesting
//
// Contract (verified against the library): the FIRST argument is `pred`;
// pred==true emits t1, pred==false emits t2. io_null arms emit nothing.
// Arms must be NON-trivially-copyable (std::string) so a real condition node
// is formed; trivially-copyable arms are collapsed to `pred?t1:t2` by value.
// ===========================================================================
void test_cond_combos()
{
	std::size_t count = 0;
	text_token tok;
	std::string const A = "A";
	std::string const B = "BBBBB"; // 5
	auto check = [&](auto mnp, std::string const &exp)
	{
		std::string got = ::fast_io::concat_std(mnp);
		require(got == exp, got, exp);
		++count;
	};

	for (bool pred : {true, false})
	{
		check(::fast_io::mnp::cond(pred, A, B), pred ? A : B);
		// (value, io_null): emits A iff pred (the non-null arm is the first member).
		check(::fast_io::mnp::cond(pred, A, ::fast_io::io_null), pred ? A : std::string{});
		// (io_null, value): the library negates the predicate so the stored selector
		// fires on the second (non-null) member; emits B iff !pred.
		check(::fast_io::mnp::cond(pred, ::fast_io::io_null, B), pred ? std::string{} : B);
		check(::fast_io::mnp::cond(pred, ::fast_io::io_null, ::fast_io::io_null), std::string{});
		check(::fast_io::mnp::cond(pred, A), pred ? A : std::string{});
		check(::fast_io::mnp::cond(pred, ::fast_io::io_null), std::string{});
	}

	for (std::size_t w : {5, 6, 10})
	{
		for (bool p : {true, false})
		{
			std::string const el = ref_token<pl::left, 'x'>(w);
			std::string const er = ref_token<pl::right, 'y'>(w);
			check(::fast_io::mnp::cond(p, ::fast_io::mnp::left(tok, w, 'x'),
									   ::fast_io::mnp::right(tok, w, 'y')),
				  p ? el : er);
		}
	}

	for (bool o : {true, false})
	{
		for (bool i : {true, false})
		{
			std::string const inner = i ? A : B;
			check(::fast_io::mnp::cond(o, ::fast_io::mnp::cond(i, A, B), ::fast_io::io_null),
				  o ? inner : std::string{});
			check(::fast_io::mnp::cond(o, ::fast_io::io_null, ::fast_io::mnp::cond(i, A, B)),
				  o ? std::string{} : inner);
		}
	}

	for (bool p : {true, false})
	{
		check(::fast_io::mnp::pack("<", ::fast_io::mnp::cond(p, A, B), ">"),
			  "<" + (p ? A : B) + ">");
		check(::fast_io::mnp::pack(::fast_io::mnp::cond(p, B, A), "|"), (p ? B : A) + "|");
	}

	for (std::size_t w : {5, 6, 10, 15, 20})
	{
		for (bool p : {true, false})
		{
			std::string const el = ref_token<pl::left, 'x'>(w);
			std::string const er = ref_token<pl::right, 'y'>(w);
			std::string const em = ref_token<pl::middle, 'z'>(w);
			check(::fast_io::mnp::cond(p, ::fast_io::mnp::left(tok, w, 'x'),
									   ::fast_io::mnp::middle(tok, w, 'z')),
				  p ? el : em);
			check(::fast_io::mnp::cond(p, ::fast_io::mnp::right(tok, w, 'y'),
									   ::fast_io::mnp::left(tok, w, 'x')),
				  p ? er : el);
		}
	}

	for (bool a : {true, false})
	{
		for (bool b : {true, false})
		{
			for (bool c : {true, false})
			{
				check(::fast_io::mnp::cond(a, ::fast_io::mnp::cond(b, A, B),
										   ::fast_io::mnp::cond(c, B, A)),
					  a ? (b ? A : B) : (c ? B : A));
			}
		}
	}

	printf("  [B] cond combos: %zu cases\n", count);
}

// ===========================================================================
// Section C: io_null / pack depth / composition
// ===========================================================================
void test_null_and_pack()
{
	std::size_t count = 0;
	text_token tok;
	std::string const A = "A";
	auto check = [&](auto mnp, std::string const &exp)
	{
		std::string got = ::fast_io::concat_std(mnp);
		require(got == exp, got, exp);
		++count;
	};

	check(::fast_io::io_null, std::string{});
	check(::fast_io::mnp::pack(::fast_io::io_null), std::string{});
	check(::fast_io::mnp::pack("a", ::fast_io::io_null, "b"), "ab");
	check(::fast_io::mnp::pack("a", ::fast_io::io_null, ::fast_io::io_null, "b"), "ab");
	check(::fast_io::mnp::cond(true, ::fast_io::io_null, A), std::string{});
	check(::fast_io::mnp::cond(false, A, ::fast_io::io_null), std::string{});

	std::string const leaf = ref_token<pl::left, '#'>(12);
	std::string const n4 = "n4" + leaf;
	std::string const n3 = "n3" + n4;
	std::string const n2 = "n2" + n3;
	std::string const n1 = "n1" + n2;
	std::string const n0 = "n0" + n1;
	check(::fast_io::mnp::pack("n0", ::fast_io::mnp::pack("n1", ::fast_io::mnp::pack("n2",
																				 ::fast_io::mnp::pack("n3",
																									 ::fast_io::mnp::pack("n4",
																														  ::fast_io::mnp::left(tok, 12, '#')))))),
		  n0);

	for (bool p1 : {true, false})
	{
		for (bool p2 : {true, false})
		{
			std::string const exp = (p1 ? std::string("1") : std::string{}) +
									(p2 ? std::string("2") : std::string{});
			check(::fast_io::mnp::pack(
					  ::fast_io::mnp::cond(p1, ::fast_io::mnp::chvw('1'), ::fast_io::io_null),
					  ::fast_io::mnp::cond(p2, ::fast_io::mnp::chvw('2'), ::fast_io::io_null)),
				  exp);
		}
	}

	for (std::size_t inner_w : {8, 10, 13})
	{
		for (std::size_t outer_w : {inner_w, inner_w + 2, std::size_t{16}})
		{
			std::string const inner = ref_token<pl::right, '.'>(inner_w);
			std::string exp;
			if (outer_w > inner.size())
			{
				exp.append(inner.data(), inner.size());
				exp.append(outer_w - inner.size(), ' ');
			}
			else
			{
				exp = inner;
			}
			check(::fast_io::mnp::left(::fast_io::mnp::right(tok, inner_w, '.'), outer_w, ' '),
				  exp);
		}
	}

	for (bool a : {true, false})
	{
		for (bool b : {true, false})
		{
			for (bool c : {true, false})
			{
				std::string exp = (a ? std::string("x") : std::string{}) +
								  (b ? std::string("y") : std::string{}) +
								  (c ? std::string("z") : std::string{});
				check(::fast_io::mnp::pack(
					  ::fast_io::mnp::cond(a, ::fast_io::mnp::chvw('x'), ::fast_io::io_null),
					  ::fast_io::mnp::cond(b, ::fast_io::mnp::chvw('y'), ::fast_io::io_null),
					  ::fast_io::mnp::cond(c, ::fast_io::mnp::chvw('z'), ::fast_io::io_null)),
					  exp);
			}
		}
	}

	for (bool a : {true, false})
	{
		for (bool b : {true, false})
		{
			std::string exp = (a ? std::string("P") : std::string{}) +
							  (b ? std::string("Q") : std::string{});
			check(::fast_io::mnp::pack(
				  ::fast_io::mnp::cond(a, ::fast_io::mnp::chvw('P'), ::fast_io::io_null),
				  ::fast_io::mnp::pack(::fast_io::mnp::cond(b, ::fast_io::mnp::chvw('Q'),
															::fast_io::io_null)),
				  ::fast_io::io_null),
				  exp);
		}
	}

	printf("  [C] null/pack combos: %zu cases\n", count);
}

} // namespace

int main()
{
	printf("semantic_cpo_combination\n");
	test_width_combos();
	test_cond_combos();
	test_null_and_pack();
	printf("all semantic CPO combination tests passed\n");
	return 0;
}
