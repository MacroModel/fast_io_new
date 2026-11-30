#pragma once
#include <algorithm>
#include <cerrno>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include <unistd.h>

namespace async_benchmark
{

inline constexpr ::std::size_t block_size{131072u};

/** @brief Rejects invalid input, failed syscalls, and mismatched completion results. */
void check(bool valid)
{
	if (!valid)
	{
		::std::perror("async copy benchmark");
		::std::abort();
	}
}

/** @brief Owns an independent file description for the life of one benchmark lane. */
struct descriptor
{
	int fd;
	explicit descriptor(int value) noexcept : fd(value)
	{}
	descriptor(descriptor const &) = delete;
	/** @brief Transfers ownership when the lane is moved into the benchmark vector. */
	descriptor(descriptor &&other) noexcept : fd(other.fd)
	{
		other.fd = -1;
	}
	/** @brief Releases the anonymous file after result verification. */
	~descriptor()
	{
		if (fd != -1)
		{
			::close(fd);
		}
	}
};

/** @brief Reads or writes an exact byte count during setup and verification. */
template <bool Write>
void transfer_all(int fd, char *data, ::std::size_t bytes)
{
	while (bytes != 0)
	{
		auto const count{Write ? ::write(fd, data, bytes) : ::read(fd, data, bytes)};
		if (count == -1 && errno == EINTR)
		{
			continue;
		}
		check(count > 0);
		auto const done{static_cast<::std::size_t>(count)};
		data += done;
		bytes -= done;
	}
}

/** @brief Opens an anonymous temporary file on the filesystem chosen by the caller. */
descriptor temporary(char const *directory)
{
	::std::string name{directory};
	name += "/fast_io_async_XXXXXX";
	int const fd{::mkstemp(name.data())};
	check(fd >= 0 && ::unlink(name.c_str()) == 0);
	return descriptor{fd};
}

/** @brief Owns independent file positions, buffer storage and one baseline completion record. */
struct lane
{
	descriptor input, output;
	::std::vector<char> buffer;
	::std::size_t offset{}, available{}, total{};
	bool writing{};

	/** @brief Allocates and primes each source outside the measured interval. */
	lane(char const *directory, ::std::size_t size, unsigned seed)
		: input(temporary(directory)), output(temporary(directory)), buffer(block_size)
	{
		for (::std::size_t offset_in_file{}; offset_in_file < size;)
		{
			auto const bytes{::std::min(block_size, size - offset_in_file)};
			for (::std::size_t i{}; i != bytes; ++i)
			{
				// Vary contents across blocks as well as across lanes.
				auto const index{offset_in_file + i};
				buffer[i] = static_cast<char>((index * 17u + (index >> 14u) + seed) & 255u);
			}
			transfer_all<true>(input.fd, buffer.data(), bytes);
			offset_in_file += bytes;
		}
	}

	/** @brief Rewinds both descriptors and resets completion state before a repetition. */
	void rewind()
	{
		check(::lseek(input.fd, 0, SEEK_SET) == 0 && ::lseek(output.fd, 0, SEEK_SET) == 0);
		offset = available = total = 0;
		writing = false;
	}

	/** @brief Advances a baseline lane by exactly the bytes confirmed in its completion. */
	bool complete(::std::ptrdiff_t count)
	{
		check(count >= 0);
		auto const bytes{static_cast<::std::size_t>(count)};
		if (writing)
		{
			check(bytes != 0 && bytes <= available - offset);
			offset += bytes;
			total += bytes;
			writing = offset != available;
		}
		else
		{
			if (bytes == 0)
			{
				return false;
			}
			offset = 0;
			available = bytes;
			writing = true;
		}
		return true;
	}

	/** @brief Verifies final length and all bytes against the original independent source. */
	void verify(::std::size_t size)
	{
		check(total == size && static_cast<::std::size_t>(::lseek(output.fd, 0, SEEK_END)) == size);
		rewind();
		::std::vector<char> expected(block_size);
		for (::std::size_t checked{}; checked != size;)
		{
			auto const bytes{::std::min(block_size, size - checked)};
			transfer_all<false>(input.fd, expected.data(), bytes);
			transfer_all<false>(output.fd, buffer.data(), bytes);
			check(::std::memcmp(buffer.data(), expected.data(), bytes) == 0);
			checked += bytes;
		}
	}
};

/** @brief Times only rewinds and complete EOF-to-EOF transfers with fresh file positions every iteration. */
template <typename Lane, typename Copy>
void measure(char const *engine, char const *directory, ::std::size_t bytes, unsigned count, unsigned repetitions, Copy copy)
{
	::std::vector<Lane> lanes;
	lanes.reserve(count);
	for (unsigned i{}; i != count; ++i)
	{
		lanes.emplace_back(directory, bytes, i);
	}
	auto run{[&] {
		for (auto &item : lanes)
		{
			item.rewind();
		}
		copy(lanes);
	}};
	run();
	auto const start{::std::chrono::steady_clock::now()};
	for (unsigned i{}; i != repetitions; ++i)
	{
		run();
	}
	auto const seconds{::std::chrono::duration<double>(::std::chrono::steady_clock::now() - start).count()};
	for (auto &item : lanes)
	{
		item.verify(bytes);
	}
	auto const gib{static_cast<double>(bytes) * count * repetitions / 1073741824.0};
	::std::printf("%s,%u,%zu,%u,%.6f,%.5f\n", engine, count, bytes, repetitions, seconds, gib / seconds);
}

/** @brief Parses the common workload arguments and instantiates the requested concurrency. */
template <typename Benchmark>
int main_impl(int argc, char **argv, Benchmark run)
{
	if (argc != 6)
	{
		::std::fputs("usage: copy ENGINE DIRECTORY MiB {1|8} REPETITIONS\n", stderr);
		return 1;
	}
	auto const bytes{static_cast<::std::size_t>(::std::strtoul(argv[3], nullptr, 10)) * 1048576u};
	auto const count{::std::strtoul(argv[4], nullptr, 10)};
	auto const repetitions{static_cast<unsigned>(::std::strtoul(argv[5], nullptr, 10))};
	check(bytes != 0 && repetitions != 0);
	if (count == 1)
	{
		run.template operator()<1>(argv[1], argv[2], bytes, repetitions);
	}
	else
	{
		check(count == 8);
		run.template operator()<8>(argv[1], argv[2], bytes, repetitions);
	}
	return 0;
}

} // namespace async_benchmark
