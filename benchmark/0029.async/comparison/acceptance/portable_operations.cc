/** @file @brief Measures four public I/O operations on identical, checked fixtures across operating systems. */
#include <fast_io_format.h>
#include <fast_io_device.h>
#include <array>
#include <charconv>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <string_view>
#include <vector>

namespace
{

using clock_type = ::std::chrono::steady_clock;

using ::std::string;
using ::std::string_view;

/** @brief Reports a failed fixture or semantic check, independently of assertions and exception mode. */
void check(bool condition)
{
	if (!condition) [[unlikely]]
	{
		::std::fputs("portable I/O benchmark verification failed\n", stderr);
		::std::abort();
	}
}

/** @brief Produces a six-digit value whose formatting and validation do not depend on locale. */
constexpr unsigned field(unsigned index) noexcept
{
	return 100000u + index % 900000u;
}

/** @brief Inserts one carriage return before each newline, matching one expanding converter. */
string expand_newlines(string_view input)
{
	string result;
	result.reserve(input.size() + input.size() / 8);
	for (char ch : input)
	{
		if (ch == '\n')
		{
			result.push_back('\r');
		}
		result.push_back(ch);
	}
	return result;
}

/** @brief Builds expected records independently of the fast_io formatter. */
string fixture(unsigned count)
{
	string result;
	result.reserve(15u * static_cast<::std::size_t>(count));
	for (unsigned i{}; i != count; ++i)
	{
		char number[6];
		auto result_number{::std::to_chars(number, number + sizeof(number), field(i))};
		check(result_number.ec == ::std::errc{} && result_number.ptr == number + sizeof(number));
		result.append("123 ").append(number, sizeof(number)).append(" 456\n");
	}
	return result;
}

/** @brief Writes binary setup bytes through the C runtime outside the measurement window. */
void seed(string const &name, string_view text)
{
	auto *file{::std::fopen(name.c_str(), "wb")};
	check(file != nullptr);
	check(::std::fwrite(text.data(), 1, text.size(), file) == text.size());
	check(::std::fclose(file) == 0);
}

/** @brief Compares every output byte and verifies exact EOF with the independent C runtime. */
void verify_file(string const &name, string_view expected)
{
	auto *file{::std::fopen(name.c_str(), "rb")};
	check(file != nullptr);
	::std::array<char, 8192> buffer;
	while (!expected.empty())
	{
		auto count{expected.size() < buffer.size() ? expected.size() : buffer.size()};
		check(::std::fread(buffer.data(), 1, count, file) == count);
		check(string_view(buffer.data(), count) == expected.substr(0, count));
		expected.remove_prefix(count);
	}
	check(::std::fgetc(file) == EOF && ::std::ferror(file) == 0);
	check(::std::fclose(file) == 0);
}

/** @brief Emits one record per operation through the typed or structural grammar. */
template <bool Mark, bool Format, typename Out>
void print_records(Out &output, unsigned count)
{
	for (unsigned index{}; index != count; ++index)
	{
		if constexpr (Mark && Format)
		{
			::fast_io::fmt::print<"123 {} 456\n">(::fast_io::mnp::async(output), field(index)).get();
		}
		else if constexpr (Format)
		{
			::fast_io::fmt::print<"123 {} 456\n">(output, field(index));
		}
		else if constexpr (Mark)
		{
			::fast_io::io::print(::fast_io::mnp::async(output), 123, " ", field(index), " 456\n").get();
		}
		else
		{
			::fast_io::io::print(output, 123, " ", field(index), " 456\n");
		}
	}
}

/** @brief Parses the same fields through any scanner with a persistent lookahead buffer. */
template <bool Mark, typename In>
void scan_records(In &input, ::std::vector<unsigned> &values)
{
	for (::std::size_t i{}; i != values.size(); i += 3)
	{
		if constexpr (Mark)
		{
			::fast_io::io::scan(::fast_io::mnp::async(input), values[i], values[i + 1], values[i + 2]).get();
		}
		else
		{
			::fast_io::io::scan(input, values[i], values[i + 1], values[i + 2]);
		}
	}
}

/** @brief Dispatches the selected output device and closes its file inside the measured operation. */
template <typename Run>
void open_output(string_view device, string const &name, string &memory, Run run)
{
	auto path{::fast_io::mnp::os_c_str(name.c_str())};
	if (device == "view")
	{
		::fast_io::obuffer_view output{memory};
		run(output);
		memory.resize(output.size());
	}
	else if (device == "buffer")
	{
		::fast_io::obuf_file output{path};
		run(output);
	}
	else if (device == "locked-c" || device == "unlocked-c")
	{
		::fast_io::c_file output{path, ::fast_io::open_mode::out};
		if (device == "locked-c")
		{
			run(output);
		}
		else
		{
			::fast_io::c_io_observer_unlocked observer{output.native_handle()};
			run(observer);
		}
	}
	else
	{
		::fast_io::native_file output(path, ::fast_io::open_mode::out);
		if (device == "raw")
		{
			run(output);
		}
		else
		{
			using ::fast_io::transcoders::lf_to_crlf;
			auto chain{::fast_io::make_otranscoder(output, lf_to_crlf{}, lf_to_crlf{})};
			run(chain);
			::fast_io::operations::output_stream_finish(chain);
		}
	}
}

/** @brief Runs an element transfer through the selected devices and preserves EOF through all four mark placements. */
template <bool MarkInput, bool MarkOutput, typename In, typename Out>
::std::size_t transmit(In &input, Out &output)
{
	if constexpr (MarkInput && MarkOutput)
	{
		return static_cast<::std::size_t>(::fast_io::io::transmit(::fast_io::mnp::async(input), ::fast_io::mnp::async(output)).get().transmitted);
	}
	else if constexpr (MarkInput)
	{
		return static_cast<::std::size_t>(::fast_io::io::transmit(::fast_io::mnp::async(input), output).get().transmitted);
	}
	else if constexpr (MarkOutput)
	{
		return static_cast<::std::size_t>(::fast_io::io::transmit(input, ::fast_io::mnp::async(output)).get().transmitted);
	}
	else
	{
		return static_cast<::std::size_t>(::fast_io::io::transmit(input, output).transmitted);
	}
}

/** @brief Writes a normalized observation so the same parser handles ELF, Mach-O and PE benchmarks. */
void publish(char const *operation, char const *implementation, string_view source, string_view target, unsigned mark,
			 unsigned round, ::std::size_t items, ::std::size_t in, ::std::size_t out, clock_type::duration elapsed)
{
	auto seconds{::std::chrono::duration<double>(elapsed).count()};
	check(seconds > 0);
	::std::printf("%s,%s,%.*s,%.*s,%u,%u,%zu,%zu,%zu,%.9f\n", operation, implementation,
				  static_cast<int>(source.size()), source.data(), static_cast<int>(target.size()), target.data(),
				  mark, round, items, in, out, seconds);
}

/** @brief Measures checked plain and structural formatting with raw, buffered, memory and converter sinks. */
void measure_print(string const &path, unsigned count, unsigned round)
{
	auto expected{fixture(count)};
	auto expanded{expand_newlines(expand_newlines(expected))};
	auto measure = [&]<bool Mark, bool Format>(string_view device) {
		string memory(device == "view" ? expected.size() : 0, '\0');
		auto before{clock_type::now()};
		open_output(device, path, memory, [&](auto &out) { print_records<Mark, Format>(out, count); });
		auto elapsed{clock_type::now() - before};
		auto const &result{device == "stack" ? expanded : expected};
		if (device == "view")
		{
			check(memory == result);
		}
		else
		{
			verify_file(path, result);
		}
		publish(Format ? "fmt-print" : "print", "fast_io", "record", device, Mark ? 2u : 0u, round, count, 0, result.size(),
				elapsed);
	};
	for (auto device : {"view", "buffer", "raw", "locked-c", "unlocked-c", "stack"})
	{
		measure.template operator()<false, false>(device);
		measure.template operator()<true, false>(device);
		measure.template operator()<false, true>(device);
		measure.template operator()<true, true>(device);
	}
	// Keep the standard buffered output comparator on the same named file workload.
	auto before{clock_type::now()};
	auto *file{::std::fopen(path.c_str(), "wb")};
	check(file != nullptr);
	::std::array<char, 131072> buffer;
	check(::std::setvbuf(file, buffer.data(), _IOFBF, buffer.size()) == 0);
	for (unsigned i{}; i != count; ++i)
	{
		check(::std::fprintf(file, "123 %u 456\n", field(i)) == 15);
	}
	check(::std::fclose(file) == 0);
	auto elapsed{clock_type::now() - before};
	verify_file(path, expected);
	publish("print", "fprintf", "record", "buffer", 0, round, count, 0, expected.size(), elapsed);
}

/** @brief Compares scanner lookahead through a finite view, file buffer, and two decoding stages. */
void measure_scan(string const &path, unsigned count, unsigned round)
{
	auto text{fixture(count)};
	auto expanded{expand_newlines(expand_newlines(text))};
	::std::vector<unsigned> values(static_cast<::std::size_t>(count) * 3u);
	auto verify = [&] {
		for (unsigned i{}; i != count; ++i)
		{
			auto const j{static_cast<::std::size_t>(i) * 3u};
			check(values[j] == 123 && values[j + 1] == field(i) && values[j + 2] == 456);
		}
	};
	auto measure = [&]<bool Mark>(string_view device) {
		auto const &physical{device == "stack" ? expanded : text};
		if (device != "view")
		{
			seed(path, physical);
		}
		auto before{clock_type::now()};
		if (device == "view")
		{
			::fast_io::ibuffer_view input{text};
			scan_records<Mark>(input, values);
		}
		else if (device == "buffer")
		{
			::fast_io::ibuf_file input{::fast_io::mnp::os_c_str(path.c_str())};
			scan_records<Mark>(input, values);
		}
		else if (device == "locked-c" || device == "unlocked-c")
		{
			::fast_io::c_file input{::fast_io::mnp::os_c_str(path.c_str()), ::fast_io::open_mode::in};
			if (device == "locked-c")
			{
				scan_records<Mark>(input, values);
			}
			else
			{
				::fast_io::c_io_observer_unlocked observer{input.native_handle()};
				scan_records<Mark>(observer, values);
			}
		}
		else
		{
			using ::fast_io::transcoders::crlf_to_lf;
			::fast_io::native_file source(::fast_io::mnp::os_c_str(path.c_str()), ::fast_io::open_mode::in);
			auto chain{::fast_io::make_itranscoder(source, crlf_to_lf{}, crlf_to_lf{})};
			::fast_io::basic_ibuf<decltype(chain)> input{::std::move(chain)};
			scan_records<Mark>(input, values);
		}
		auto elapsed{clock_type::now() - before};
		verify();
		publish("scan", "fast_io", device, "record", Mark ? 1u : 0u, round, count, physical.size(), 0, elapsed);
	};
	for (auto device : {"view", "buffer", "locked-c", "unlocked-c", "stack"})
	{
		measure.template operator()<false>(device);
		measure.template operator()<true>(device);
	}
	auto before{clock_type::now()};
	char const *cursor{text.data()};
	for (auto &value : values)
	{
		auto parsed{::std::from_chars(cursor, text.data() + text.size(), value)};
		check(parsed.ec == ::std::errc{});
		cursor = parsed.ptr + 1;
	}
	auto elapsed{clock_type::now() - before};
	check(cursor == text.data() + text.size());
	verify();
	publish("scan", "from_chars", "view", "record", 0, round, count, text.size(), 0, elapsed);

	seed(path, text);
	before = clock_type::now();
	auto *file{::std::fopen(path.c_str(), "rb")};
	check(file != nullptr);
	::std::array<char, 131072> buffer;
	check(::std::setvbuf(file, buffer.data(), _IOFBF, buffer.size()) == 0);
	for (::std::size_t offset{}; offset != values.size(); offset += 3)
	{
		check(::std::fscanf(file, "%u %u %u", &values[offset], &values[offset + 1], &values[offset + 2]) == 3);
	}
	check(::std::fclose(file) == 0);
	elapsed = clock_type::now() - before;
	verify();
	publish("scan", "fscanf", "buffer", "record", 0, round, count, text.size(), 0, elapsed);
}

/** @brief Converts actual decimal text, with one input token per item and an independently checked result. */
void measure_to(unsigned count, unsigned round)
{
	::std::vector<::std::array<char, 8>> tokens(count);
	::std::vector<unsigned> result(count);
	for (unsigned i{}; i != count; ++i)
	{
		check(::std::to_chars(tokens[i].data(), tokens[i].data() + 6, field(i)).ec == ::std::errc{});
	}
	auto measure = [&](char const *op, char const *implementation, auto parse) {
		auto before{clock_type::now()};
		for (unsigned i{}; i != count; ++i)
		{
			result[i] = parse(string_view(tokens[i].data(), 6));
		}
		auto elapsed{clock_type::now() - before};
		for (unsigned i{}; i != count; ++i)
		{
			check(result[i] == field(i));
		}
		publish(op, implementation, "decimal", "unsigned", 0, round, count, 6u * static_cast<::std::size_t>(count),
				0, elapsed);
	};
	measure("to", "fast_io", [](string_view text) { return ::fast_io::to<unsigned>(text); });
	measure("fmt-to", "fast_io", [](string_view text) { return ::fast_io::fmt::to<"{}", unsigned>(text); });
	measure("to", "from_chars", [](string_view text) {
		unsigned value{};
		auto parsed{::std::from_chars(text.data(), text.data() + text.size(), value)};
		check(parsed.ec == ::std::errc{} && parsed.ptr == text.data() + text.size());
		return value;
	});
}

/** @brief Constructs the requested input concept with its own file position or finite borrowed range. */
template <typename Run>
void open_input(string_view device, string const &name, string const &memory, Run run)
{
	auto path{::fast_io::mnp::os_c_str(name.c_str())};
	if (device == "view")
	{
		::fast_io::ibuffer_view input{memory};
		run(input);
	}
	else if (device == "buffer")
	{
		::fast_io::ibuf_file input{path};
		run(input);
	}
	else
	{
		::fast_io::native_file input(path, ::fast_io::open_mode::in);
		if (device == "raw")
		{
			run(input);
		}
		else
		{
			using ::fast_io::transcoders::crlf_to_lf;
			auto chain{::fast_io::make_itranscoder(input, crlf_to_lf{}, crlf_to_lf{})};
			run(chain);
		}
	}
}

/** @brief Measures all sixteen device pairings and all four placements against one byte oracle. */
void measure_transmit(string const &input_path, string const &output_path, unsigned bytes, unsigned repeat, unsigned round)
{
	auto data{fixture((bytes + 14u) / 15u)};
	data.resize(bytes);
	auto expanded{expand_newlines(expand_newlines(data))};
	auto measure = [&]<bool MarkInput, bool MarkOutput>(string_view source, string_view target) {
		auto const &physical_input{source == "stack" ? expanded : data};
		auto const &physical_output{target == "stack" ? expanded : data};
		string memory(target == "view" ? physical_output.size() : 0, '\0');
		if (source != "view")
		{
			seed(input_path, physical_input);
		}
		auto before{clock_type::now()};
		for (unsigned i{}; i != repeat; ++i)
		{
			open_input(source, input_path, data, [&](auto &input) {
				open_output(target, output_path, memory, [&](auto &output) {
					check(transmit<MarkInput, MarkOutput>(input, output) == data.size());
				});
			});
		}
		auto elapsed{clock_type::now() - before};
		if (target == "view")
		{
			check(memory == physical_output);
		}
		else
		{
			verify_file(output_path, physical_output);
		}
		publish("transmit", "fast_io", source, target, (MarkInput ? 1u : 0u) + (MarkOutput ? 2u : 0u),
				round, repeat, physical_input.size() * repeat, physical_output.size() * repeat, elapsed);
	};
	for (auto source : {"view", "buffer", "raw", "stack"})
	{
		for (auto target : {"view", "buffer", "raw", "stack"})
		{
			measure.template operator()<false, false>(source, target);
			measure.template operator()<true, false>(source, target);
			measure.template operator()<false, true>(source, target);
			measure.template operator()<true, true>(source, target);
		}
	}
	seed(input_path, data);
	::std::vector<char> buffer(131072u);
	auto before{clock_type::now()};
	for (unsigned i{}; i != repeat; ++i)
	{
		auto *input{::std::fopen(input_path.c_str(), "rb")};
		auto *output{::std::fopen(output_path.c_str(), "wb")};
		check(input != nullptr && output != nullptr);
		::std::size_t repeated_bytes{};
		while (auto size = ::std::fread(buffer.data(), 1, buffer.size(), input))
		{
			check(::std::fwrite(buffer.data(), 1, size, output) == size);
			repeated_bytes += size;
		}
		check(::std::ferror(input) == 0 && repeated_bytes == data.size());
		check(::std::fclose(input) == 0 && ::std::fclose(output) == 0);
	}
	auto elapsed{clock_type::now() - before};
	verify_file(output_path, data);
	publish("transmit", "fread-fwrite", "raw", "raw", 0, round, repeat, data.size() * repeat, data.size() * repeat, elapsed);
}

} // namespace

/** @brief Runs the same checked portable workload against a private directory chosen by the runner. */
int main(int argc, char **argv)
{
	if (argc != 7)
	{
		::std::fputs("Usage: portable_operations DIRECTORY ROUNDS RECORDS COPY_BYTES COPIES GROUP\n", stderr);
		return 2;
	}
	string path{argv[1]};
	auto read_unsigned = [](char const *arg) { return static_cast<unsigned>(::std::strtoul(arg, nullptr, 10)); };
	auto const rounds{read_unsigned(argv[2])};
	auto const count{read_unsigned(argv[3])};
	auto const bytes{read_unsigned(argv[4])};
	auto const repeat{read_unsigned(argv[5])};
	string_view group{argv[6]};
	check(rounds != 0 && count != 0 && bytes != 0 && bytes <= (16u << 20) && repeat != 0);
	check(group == "all" || group == "print" || group == "scan" || group == "to" || group == "transmit");
	auto const in{path + "/bench-input.bin"};
	auto const out{path + "/bench-output.bin"};
	::std::puts("operation,provider,input,output,mark,round,items,input_bytes,output_bytes,seconds");
	for (unsigned round{1}; round <= rounds; ++round)
	{
		if (group == "all" || group == "print")
		{
			measure_print(out, count, round);
		}
		if (group == "all" || group == "scan")
		{
			measure_scan(in, count, round);
		}
		if (group == "all" || group == "to")
		{
			measure_to(count, round);
		}
		if (group == "all" || group == "transmit")
		{
			measure_transmit(in, out, bytes, repeat, round);
		}
		check(::std::fflush(stdout) == 0);
	}
	::std::remove(in.c_str());
	::std::remove(out.c_str());
}
