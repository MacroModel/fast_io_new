/** @file @brief Benchmarks finite, independently decodable stacks through the public fast_io entry points. */
#include "../record_fixture.h"
#include "../shape_fixture.h"
#include "../../../../tests/0002.printscan/scan_concept_support.h"
#include "providers.h"
#include "meter.h"
#include <fstream>
#include <iostream>

namespace transform_matrix
{
using namespace async_shape_fixture;
using namespace scan_concept_harness;

inline constexpr char suffix[]{" 汉🙂\n"};

/** @brief Retains each destination until verification after the hardware window. */
struct parsed
{
	fixed_record_target<2> a;
	literal_target<false> b;
	literal_target<true> c;
	fixed_record_target<3> d;
	unsigned x{}, y{}, z{};
	fixed_record_target<sizeof(suffix) - 1> tail;
};

/** @brief Checks byte-level scanner assignments, operation counts and all three numeric results. */
bool matches(parsed const &p, unsigned i)
{
	return p.a.calls == 1 && std::string_view(p.a.value.data(), 2) == "AA" &&
		   p.b.commits == 1 && literal_equals(p.b, "BBB") && p.c.commits == 1 && literal_equals(p.c, "CCCC") &&
		   p.d.calls == 1 && std::string_view(p.d.value.data(), 3) == "D::" &&
		   p.x == 123 && p.y == 456 && p.z == value(i) && p.tail.calls == 1 &&
		   std::string_view(p.tail.value.data(), p.tail.value.size()) == suffix;
}

/** @brief Delivers one record with four size protocols, a scatter, three constant tiers, and Unicode text. */
template <bool Format, bool Async = false, typename Out>
void emit(Out &out, unsigned i) FAST_IO_BENCH_THROWS
{
	auto send = [&](auto const &...args) FAST_IO_BENCH_THROWS {
		if constexpr (Format && Async)
		{
			return fast_io::fmt::print<"{}{}{}{}{}{}{}{}{}{}{}{}{}{}">(::fast_io::mnp::async(out), args...);
		}
		else if constexpr (Async)
		{
			return fast_io::io::print(::fast_io::mnp::async(out), args...);
		}
		else if constexpr (Format)
		{
			return fast_io::fmt::print<"{}{}{}{}{}{}{}{}{}{}{}{}{}{}">(out, args...);
		}
		else
		{
			return fast_io::io::print(out, args...);
		}
	};
	if constexpr (requires { send(field<shape::static_exact>{2}, field<shape::dynamic_exact>{3},
								  "|", field<shape::static_max>{4}, "|", field<shape::dynamic_max>{1}, separator{},
								  fast_io::mnp::static_arg<123u>, " ", 456u, " ", value(i), " ", "汉🙂\n")
								 .get(); })
	{
		send(field<shape::static_exact>{2}, field<shape::dynamic_exact>{3}, "|", field<shape::static_max>{4}, "|",
			 field<shape::dynamic_max>{1}, separator{}, fast_io::mnp::static_arg<123u>, " ", 456u, " ", value(i), " ", "汉🙂\n")
			.get();
	}
	else
	{
		send(field<shape::static_exact>{2}, field<shape::dynamic_exact>{3}, "|", field<shape::static_max>{4}, "|",
			 field<shape::dynamic_max>{1}, separator{}, fast_io::mnp::static_arg<123u>, " ", 456u, " ", value(i), " ", "汉🙂\n");
	}
}

/** @brief Relays one request through the four legal position-dependent markings. */
template <typename In, typename Out>
std::size_t relay(In &in, Out &out, unsigned mark) FAST_IO_BENCH_THROWS
{

	if (mark == 3)
	{
		return fast_io::io::transmit(::fast_io::mnp::async(in), ::fast_io::mnp::async(out)).get().transmitted;
	}
	if (mark == 2)
	{
		return fast_io::io::transmit(in, ::fast_io::mnp::async(out)).get().transmitted;
	}
	if (mark == 1)
	{
		return fast_io::io::transmit(::fast_io::mnp::async(in), out).get().transmitted;
	}
	return fast_io::io::transmit(in, out).transmitted;
}

/** @brief Dispatches by chain depth before entering the public operation with its concrete stream type. */
template <bool Input, typename Physical, typename F>
void visit(Physical &physical, std::string const &plan, bool reverse, EVP_PKEY *key, F &&body, bool &valid) FAST_IO_BENCH_THROWS
{
	if (plan == "-")
	{
		body(physical);
		return;
	}
	std::array<stage, 4> stages{};
	auto const n{plan.size()};
	for (std::size_t i{}; i != n; ++i)
	{
		// Both constructor lists start at the wire side. The public plan reads from plaintext to wire.
		stages[i].start(plan[n - i - 1], reverse, key);
	}
	auto open = [&]<std::size_t... I>(std::index_sequence<I...>) FAST_IO_BENCH_THROWS {
		if constexpr (Input)
		{
			auto in{fast_io::make_itranscoder(physical, engine{&stages[I]}...)};
			body(in);
		}
		else
		{
			auto out{fast_io::make_otranscoder(physical, engine{&stages[I]}...)};
			body(out);
			out.finish();
		}
	};
	switch (n)
	{
	case 1:
		open(std::make_index_sequence<1>{});
		break;
	case 2:
		open(std::make_index_sequence<2>{});
		break;
	case 3:
		open(std::make_index_sequence<3>{});
		break;
	case 4:
		open(std::make_index_sequence<4>{});
		break;
	default:
		std::abort();
	}
	for (std::size_t i{}; i != n; ++i)
	{
		valid &= !stages[i].failed;
	}
}

/** @brief Captures parsing through precise, context-only, hybrid and numeric targets and forces terminal EOF. */
template <typename Stream>
void parse(Stream &source, bool mark, std::vector<parsed> &values, bool &valid) FAST_IO_BENCH_THROWS
{
	auto consume = [&](auto &in) FAST_IO_BENCH_THROWS {
		for (auto &p : values)
		{
			if (mark)
			{
				fast_io::io::scan(::fast_io::mnp::async(in), p.a, p.b, p.c, p.d, p.x, p.y, p.z, p.tail).get();
			}
			else
			{
				fast_io::io::scan(in, p.a, p.b, p.c, p.d, p.x, p.y, p.z, p.tail);
			}
		}
		// A trailing Unicode fragment or corrupt RSA block must be observed even after the last assignment.
		char excess;
		valid &= fast_io::operations::read_some(in, &excess, &excess + 1) == &excess;
	};
	if constexpr (requires { source.curr_ptr; })
	{
		consume(source);
	}
	else
	{
		fast_io::basic_ibuf<Stream> in{std::move(source)};
		consume(in);
	}
}

/** @brief Performs one timed operation, retaining its output for an independent language implementation. */
struct request
{
	std::string op, src, dest, wire;
	unsigned marks, records;
	EVP_PKEY *key;
	std::string bytes;
	std::vector<parsed> fields;
	std::vector<unsigned> numbers;
	bool valid{true};
	std::size_t logical{};

	/** @brief Constructs fresh stages and runs the requested operation once on resident physical endpoints. */
	void run() FAST_IO_BENCH_THROWS
	{
		bytes.clear();
		fast_io::ostring_ref_std out{&bytes};
		fast_io::ibuffer_view in{wire};
		if (op == "print" || op == "fmt")
		{
			visit<false>(out, dest, false, key, [&](auto &o) FAST_IO_BENCH_THROWS {
				for (unsigned i{}; i != records; ++i)
				{
					if (marks)
					{

						if (op == "fmt") { emit<true,true>(o, i); } else { emit<false,true>(o, i); }
					}
					else if (op == "fmt") { emit<true>(o, i); } else { emit<false>(o, i); }
				} }, valid);
		}
		else if (op == "scan" || op == "transmit" || op == "reject")
		{
			visit<true>(in, src, true, key, [&](auto &input) FAST_IO_BENCH_THROWS {
				if (op == "scan")
				{
					std::fill(fields.begin(), fields.end(), parsed{});
					parse(input, marks != 0, fields, valid);
				}
				else
				{
					visit<false>(out, dest, false, key, [&](auto &output) FAST_IO_BENCH_THROWS {
						logical = relay(input, output, marks);
					}, valid);
				} }, valid);
		}
		else
		{
			for (unsigned i{}; i != records; ++i)
			{
				auto n{1000u + i % 1000u};
				numbers[i] = op == "to" ? fast_io::to<unsigned>(fast_io::mnp::static_arg<1u>, 23u, n) : fast_io::fmt::to<"{}{}{}", unsigned>(fast_io::mnp::static_arg<1u>, 23u, n);
			}
		}
	}
	/** @brief Maps status from a return-code provider to the active exception domain before publishing success. */
	void checked() FAST_IO_BENCH_THROWS
	{
		valid = true;
		run();
		if (!valid)
		{
#if defined(__HERBCEPTIONS__)
			throw throws ::std::parse_errc::invalid;
#else
			::fast_io::throw_parse_code(::fast_io::parse_code::invalid);
#endif
		}
	}

	/** @brief Carries a checked transformation failure across a real coroutine result boundary. */
	::fast_io::async::task<void> checked_task() FAST_IO_BENCH_THROWS
	{
		checked();
		co_return;
	}

	/** @brief Accepts only the precise requested data error, including a legacy payload observed by a dual caller. */
	bool rejected()
	{
#if defined(__cpp_exceptions)
		try
		{
#endif
#if defined(__HERBCEPTIONS__)
			try
			{
#endif
				if (marks)
				{
					checked_task().get();
				}
				else
				{
					checked();
				}
#if defined(__HERBCEPTIONS__)
			}
			catch throws(::std::error e)
			{
				if (e == ::std::parse_errc::invalid)
				{
					return true;
				}
#if defined(__cpp_exceptions)
				e.throw_legacy_exception();
#endif
				return false;
			}
#endif
#if defined(__cpp_exceptions)
		}
		catch (::fast_io::error const &e)
		{
			return e.domain == ::fast_io::parse_domain_value && e.code == static_cast<::std::size_t>(::fast_io::parse_code::invalid);
		}
#endif
		return false;
	}
};

/** @brief Runs a persistent benchmark process with PEM parsing and physical fixture I/O outside timing. */
int serve(char const *pem) FAST_IO_BENCH_THROWS
{
	auto *file{std::fopen(pem, "r")};
	if (!file)
	{
		return 2;
	}
	std::unique_ptr<EVP_PKEY, decltype(&EVP_PKEY_free)> key{PEM_read_PrivateKey(file, nullptr, nullptr, nullptr), EVP_PKEY_free};
	std::fclose(file);
	if (!key || EVP_PKEY_get_bits(key.get()) != 2048)
	{
		return 2;
	}
	int fd{matrix_meter()};
	std::string op, src, dest, input, output;
	unsigned mark{}, count{}, repeat{};
	while (std::cin >> op >> mark >> src >> dest >> count >> repeat >> input >> output)
	{
		std::ifstream fixture(input, std::ios::binary);
		if (!fixture)
		{
			return 3;
		}
		request row{op, src, dest, {std::istreambuf_iterator<char>(fixture), {}}, mark, count, key.get()};
		if (op == "scan")
		{
			row.fields.resize(count);
		}
		if (op == "to" || op == "fmt-to")
		{
			row.numbers.resize(count);
		}
		auto measurement{matrix_begin(fd)};
		if (op == "reject")
		{
			unsigned caught{};
			for (unsigned j{}; j != repeat; ++j)
			{
				caught += row.rejected();
			}
			row.valid = caught == repeat;
		}
		else
		{
			for (unsigned j{}; j != repeat; ++j)
			{
				row.run();
			}
		}
		auto const cycles{matrix_end(fd, &measurement)};
		for (unsigned i{}; i != row.fields.size(); ++i)
		{
			row.valid &= matches(row.fields[i], i);
		}
		for (unsigned i{}; i != row.numbers.size(); ++i)
		{
			row.valid &= row.numbers[i] == 1231000u + i % 1000u;
		}
		std::ofstream result(output, std::ios::binary);
		result.write(row.bytes.data(), static_cast<std::streamsize>(row.bytes.size()));
		result.close();
		if (!result)
		{
			return 3;
		}
		std::cout << measurement.ns << ' ' << cycles << ' ' << row.valid << ' ' << row.logical << ' ' << row.bytes.size() << std::endl;
	}
	close(fd);
	return 0;
}
} // namespace transform_matrix

/** @brief Makes a language-ABI exception terminate the measurement with an unambiguous nonzero exit. */
int main(int argc, char **argv)
{
	if (argc != 2)
	{
		return 2;
	}
#if defined(__HERBCEPTIONS__)
	try
	{
		return transform_matrix::serve(argv[1]);
	}
	catch throws(std::error)
	{
		return 4;
	}
#else
	return transform_matrix::serve(argv[1]);
#endif
}
