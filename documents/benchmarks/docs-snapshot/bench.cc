#include <algorithm>
#include <array>
#include <atomic>
#include <bit>
#include <cfloat>
#include <charconv>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <filesystem>
#include <format>
#include <fstream>
#include <limits>
#include <random>
#include <string>
#include <string_view>
#include <sys/stat.h>
#include <unistd.h>
#include <vector>

#include <fast_io.h>
#include <fast_io_device.h>
#include <fast_io_dsal/string.h>

namespace
{

using clock_type = std::chrono::steady_clock;

template <typename T>
inline void do_not_optimize(T const &val) noexcept
{
	asm volatile("" : : "r,m"(val) : "memory");
}

inline std::uint64_t fnv1a_update(std::uint64_t h, void const *data, std::size_t n) noexcept
{
	auto const *p = static_cast<unsigned char const *>(data);
	for (std::size_t i = 0; i < n; ++i)
	{
		h ^= static_cast<std::uint64_t>(p[i]);
		h *= 1099511628211ULL;
	}
	return h;
}

inline std::uint64_t hash_file_and_check_size(char const *path, std::size_t expected_size)
{
	int fd = ::open(path, O_RDONLY);
	if (fd < 0)
	{
		std::fprintf(stderr, "verify: failed to open %s\n", path);
		std::abort();
	}
	struct stat st{};
	if (::fstat(fd, &st) != 0 || static_cast<std::size_t>(st.st_size) != expected_size)
	{
		std::fprintf(stderr, "verify: size mismatch on %s (got %lld, expected %zu)\n",
					 path, static_cast<long long>(st.st_size), expected_size);
		::close(fd);
		std::abort();
	}
	std::vector<char> buf(1u << 20);
	std::uint64_t h = 14695981039346656037ULL;
	std::size_t total = 0;
	for (;;)
	{
		ssize_t r = ::read(fd, buf.data(), buf.size());
		if (r < 0)
		{
			if (errno == EINTR) continue;
			std::fprintf(stderr, "verify: read failed on %s\n", path);
			::close(fd);
			std::abort();
		}
		if (r == 0) break;
		h = fnv1a_update(h, buf.data(), static_cast<std::size_t>(r));
		total += static_cast<std::size_t>(r);
	}
	::close(fd);
	if (total != expected_size)
	{
		std::fprintf(stderr, "verify: short read on %s\n", path);
		std::abort();
	}
	return h;
}

inline std::uint32_t int_value_at(std::size_t i) noexcept
{
	return static_cast<std::uint32_t>(i * 429u + (i & 31u));
}

struct CaseResult
{
	std::size_t ops{};
	std::size_t bytes{};
	std::vector<std::uint64_t> elapsed_ns;
};

template <typename PrepareFn, typename RunFn, typename VerifyFn>
CaseResult run_timed(std::size_t warmup, std::size_t rounds, std::size_t ops, std::size_t bytes,
					 PrepareFn &&prepare, RunFn &&run_once, VerifyFn &&verify)
{
	prepare();
	for (std::size_t w = 0; w < warmup; ++w)
	{
		run_once();
		verify();
	}
	CaseResult res;
	res.ops = ops;
	res.bytes = bytes;
	res.elapsed_ns.reserve(rounds);
	for (std::size_t r = 0; r < rounds; ++r)
	{
		auto const t0 = clock_type::now();
		run_once();
		std::atomic_signal_fence(std::memory_order_seq_cst);
		auto const t1 = clock_type::now();
		auto const ns = static_cast<std::uint64_t>(
			std::chrono::duration_cast<std::chrono::nanoseconds>(t1 - t0).count());
		verify();
		res.elapsed_ns.push_back(ns);
	}
	return res;
}

// ---------------------------------------------------------------------------
// Group 1: print-int
// ---------------------------------------------------------------------------
constexpr std::size_t PRINT_INT_N = 10'000'000u;
constexpr char PRINT_INT_PATH[] = "/dev/shm/fio_docs_print_int.txt";

struct PrintIntRef
{
	std::size_t bytes{};
	std::uint64_t hash{};
};

PrintIntRef compute_print_int_ref()
{
	PrintIntRef ref{};
	ref.hash = 14695981039346656037ULL;
	char buf[32];
	for (std::size_t i = 0; i < PRINT_INT_N; ++i)
	{
		auto const v = int_value_at(i);
		auto [ptr, ec] = std::to_chars(buf, buf + sizeof(buf), v);
		if (ec != std::errc{}) std::abort();
		*ptr++ = '\n';
		auto const len = static_cast<std::size_t>(ptr - buf);
		ref.bytes += len;
		ref.hash = fnv1a_update(ref.hash, buf, len);
	}
	return ref;
}

CaseResult bench_print_int(int case_idx, std::size_t warmup, std::size_t rounds)
{
	auto const ref = compute_print_int_ref();
	auto cleanup = [] { ::unlink(PRINT_INT_PATH); };
	auto verify = [&] {
		auto const h = hash_file_and_check_size(PRINT_INT_PATH, ref.bytes);
		if (h != ref.hash)
		{
			std::fprintf(stderr, "print-int verify hash mismatch!\n");
			std::abort();
		}
	};

	CaseResult res;
	if (case_idx == 0)
	{
		res = run_timed(warmup, rounds, PRINT_INT_N, ref.bytes, [] {}, [&] {
			fast_io::obuf_file obf(PRINT_INT_PATH);
			for (std::size_t i = 0; i < PRINT_INT_N; ++i)
			{
				fast_io::io::println(obf, int_value_at(i));
			}
		}, verify);
	}
	else if (case_idx == 1)
	{
		res = run_timed(warmup, rounds, PRINT_INT_N, ref.bytes, [] {}, [&] {
			FILE *fp = std::fopen(PRINT_INT_PATH, "wb");
			if (!fp) std::abort();
			for (std::size_t i = 0; i < PRINT_INT_N; ++i)
			{
				if (std::fprintf(fp, "%u\n", int_value_at(i)) < 0) std::abort();
			}
			if (std::fclose(fp) != 0) std::abort();
		}, verify);
	}
	else if (case_idx == 2)
	{
		res = run_timed(warmup, rounds, PRINT_INT_N, ref.bytes, [] {}, [&] {
			std::ofstream ofs(PRINT_INT_PATH, std::ios::binary | std::ios::trunc);
			if (!ofs) std::abort();
			for (std::size_t i = 0; i < PRINT_INT_N; ++i)
			{
				ofs << int_value_at(i) << '\n';
			}
			ofs.close();
			if (!ofs) std::abort();
		}, verify);
	}
	else if (case_idx == 3)
	{
		res = run_timed(warmup, rounds, PRINT_INT_N, ref.bytes, [] {}, [&] {
			std::array<char, 65536> buf;
			char *p = buf.data();
			char *const end = p + buf.size();
			FILE *fp = std::fopen(PRINT_INT_PATH, "wb");
			if (!fp) std::abort();
			for (std::size_t i = 0; i < PRINT_INT_N; ++i)
			{
				if (end - p < 32)
				{
					auto const chunk = static_cast<std::size_t>(p - buf.data());
					if (std::fwrite(buf.data(), 1, chunk, fp) != chunk) std::abort();
					p = buf.data();
				}
				p = std::format_to(p, "{}\n", int_value_at(i));
			}
			if (p != buf.data())
			{
				auto const chunk = static_cast<std::size_t>(p - buf.data());
				if (std::fwrite(buf.data(), 1, chunk, fp) != chunk) std::abort();
			}
			if (std::fclose(fp) != 0) std::abort();
		}, verify);
	}
	else
	{
		std::abort();
	}
	cleanup();
	return res;
}

// ---------------------------------------------------------------------------
// Group 2: int-to-string
// ---------------------------------------------------------------------------
constexpr std::size_t INT_TO_STR_N = 10'000'000u;

struct IntStrCheck
{
	std::size_t total_len{};
	std::uint64_t hash{};
};

inline void mix_token(IntStrCheck &acc, char const *s, std::size_t len, std::size_t i) noexcept
{
	acc.total_len += len;
	std::uint64_t w = static_cast<unsigned char>(s[0]) | (static_cast<std::uint64_t>(static_cast<unsigned char>(s[len - 1])) << 8u) |
					  (static_cast<std::uint64_t>(len) << 16u);
	acc.hash ^= (w * 0x9e3779b97f4a7c15ULL) ^ (i * 0xbf58476d1ce4e5b9ULL);
}

IntStrCheck compute_int_str_ref()
{
	IntStrCheck ref{};
	char buf[32];
	for (std::size_t i = 0; i < INT_TO_STR_N; ++i)
	{
		auto const v = int_value_at(i);
		auto [ptr, ec] = std::to_chars(buf, buf + sizeof(buf), v);
		if (ec != std::errc{}) std::abort();
		mix_token(ref, buf, static_cast<std::size_t>(ptr - buf), i);
	}
	return ref;
}

CaseResult bench_int_to_string(int case_idx, std::size_t warmup, std::size_t rounds)
{
	auto const ref = compute_int_str_ref();
	IntStrCheck last{};
	auto verify = [&] {
		if (last.total_len != ref.total_len || last.hash != ref.hash)
		{
			std::fprintf(stderr, "int-to-string verify mismatch: len=%zu vs %zu, hash=%llu vs %llu\n",
						 last.total_len, ref.total_len,
						 static_cast<unsigned long long>(last.hash),
						 static_cast<unsigned long long>(ref.hash));
			std::abort();
		}
	};

	if (case_idx == 0)
	{
		return run_timed(warmup, rounds, INT_TO_STR_N, ref.total_len, [] {}, [&] {
			IntStrCheck acc{};
			char buf[32];
			for (std::size_t i = 0; i < INT_TO_STR_N; ++i)
			{
				char *end = fast_io::print_reserve_define(fast_io::io_reserve_type<char, std::uint32_t>, buf, int_value_at(i));
				mix_token(acc, buf, static_cast<std::size_t>(end - buf), i);
			}
			last = acc;
			do_not_optimize(last);
		}, verify);
	}
	else if (case_idx == 1)
	{
		return run_timed(warmup, rounds, INT_TO_STR_N, ref.total_len, [] {}, [&] {
			IntStrCheck acc{};
			for (std::size_t i = 0; i < INT_TO_STR_N; ++i)
			{
				std::string s = fast_io::concat_std(int_value_at(i));
				mix_token(acc, s.data(), s.size(), i);
			}
			last = acc;
			do_not_optimize(last);
		}, verify);
	}
	else if (case_idx == 2)
	{
		return run_timed(warmup, rounds, INT_TO_STR_N, ref.total_len, [] {}, [&] {
			IntStrCheck acc{};
			char buf[32];
			for (std::size_t i = 0; i < INT_TO_STR_N; ++i)
			{
				auto [ptr, ec] = std::to_chars(buf, buf + sizeof(buf), int_value_at(i));
				mix_token(acc, buf, static_cast<std::size_t>(ptr - buf), i);
			}
			last = acc;
			do_not_optimize(last);
		}, verify);
	}
	else if (case_idx == 3)
	{
		return run_timed(warmup, rounds, INT_TO_STR_N, ref.total_len, [] {}, [&] {
			IntStrCheck acc{};
			for (std::size_t i = 0; i < INT_TO_STR_N; ++i)
			{
				std::string s = std::to_string(int_value_at(i));
				mix_token(acc, s.data(), s.size(), i);
			}
			last = acc;
			do_not_optimize(last);
		}, verify);
	}
	else if (case_idx == 4)
	{
		return run_timed(warmup, rounds, INT_TO_STR_N, ref.total_len, [] {}, [&] {
			IntStrCheck acc{};
			char buf[32];
			for (std::size_t i = 0; i < INT_TO_STR_N; ++i)
			{
				int n = std::snprintf(buf, sizeof(buf), "%u", int_value_at(i));
				if (n <= 0) std::abort();
				mix_token(acc, buf, static_cast<std::size_t>(n), i);
			}
			last = acc;
			do_not_optimize(last);
		}, verify);
	}
	std::abort();
}

// ---------------------------------------------------------------------------
// Group 3: float-shortest
// ---------------------------------------------------------------------------
constexpr std::size_t FLOAT_SHORTEST_N = 2'000'000u;

std::vector<double> make_diverse_doubles()
{
	std::vector<double> vals(FLOAT_SHORTEST_N);
	constexpr std::array<double, 12> edges{
		0.0, -0.0, 1.0, -1.0, 0.1, 0.2, 0.3, 0.1 + 0.2,
		std::numeric_limits<double>::denorm_min(),
		-std::numeric_limits<double>::denorm_min(),
		std::numeric_limits<double>::min(),
		std::numeric_limits<double>::max()
	};
	std::mt19937_64 rng{0x20261207ULL};
	for (std::size_t i = 0; i < FLOAT_SHORTEST_N; ++i)
	{
		if (i < edges.size())
		{
			vals[i] = edges[i];
		}
		else if ((i & 7u) == 0)
		{
			vals[i] = static_cast<double>(static_cast<std::int64_t>(rng() % 2000001u) - 1000000) * 0.0625;
		}
		else
		{
			std::uint64_t bits = rng();
			while (((bits >> 52u) & 2047u) == 2047u)
			{
				bits = rng();
			}
			vals[i] = std::bit_cast<double>(bits);
		}
	}
	return vals;
}

template <typename FormatFn>
IntStrCheck verify_all_doubles_roundtrip(std::vector<double> const &vals, FormatFn &&fmt_fn)
{
	IntStrCheck acc{};
	char buf[64];
	for (std::size_t i = 0; i < vals.size(); ++i)
	{
		std::size_t len = fmt_fn(buf, sizeof(buf), vals[i]);
		if (len == 0 || len >= sizeof(buf)) std::abort();
		double parsed{};
		auto [ptr, ec] = std::from_chars(buf, buf + len, parsed);
		if (ec != std::errc{} || ptr != buf + len ||
			std::bit_cast<std::uint64_t>(parsed) != std::bit_cast<std::uint64_t>(vals[i]))
		{
			std::fprintf(stderr, "float-shortest round-trip failure at idx %zu: '%.*s'\n",
						 i, static_cast<int>(len), buf);
			std::abort();
		}
		mix_token(acc, buf, len, i);
	}
	return acc;
}

CaseResult bench_float_shortest(int case_idx, std::size_t warmup, std::size_t rounds)
{
	auto const vals = make_diverse_doubles();
	IntStrCheck ref{};
	IntStrCheck last{};

	auto verify = [&] {
		if (last.total_len != ref.total_len || last.hash != ref.hash)
		{
			std::fprintf(stderr, "float-shortest verify mismatch!\n");
			std::abort();
		}
	};

	if (case_idx == 0)
	{
		ref = verify_all_doubles_roundtrip(vals, [](char *buf, std::size_t cap, double d) -> std::size_t {
			fast_io::obuffer_view out{buf, buf + cap};
			fast_io::io::print(out, d);
			return out.size();
		});
		return run_timed(warmup, rounds, FLOAT_SHORTEST_N, ref.total_len, [] {}, [&] {
			IntStrCheck acc{};
			char buf[64];
			for (std::size_t i = 0; i < FLOAT_SHORTEST_N; ++i)
			{
				fast_io::obuffer_view out{buf, buf + sizeof(buf)};
				fast_io::io::print(out, vals[i]);
				mix_token(acc, buf, out.size(), i);
			}
			last = acc;
			do_not_optimize(last);
		}, verify);
	}
	else if (case_idx == 1)
	{
		ref = verify_all_doubles_roundtrip(vals, [](char *buf, std::size_t cap, double d) -> std::size_t {
			auto [ptr, ec] = std::to_chars(buf, buf + cap, d, std::chars_format::general);
			if (ec != std::errc{}) std::abort();
			return static_cast<std::size_t>(ptr - buf);
		});
		return run_timed(warmup, rounds, FLOAT_SHORTEST_N, ref.total_len, [] {}, [&] {
			IntStrCheck acc{};
			char buf[64];
			for (std::size_t i = 0; i < FLOAT_SHORTEST_N; ++i)
			{
				auto [ptr, ec] = std::to_chars(buf, buf + sizeof(buf), vals[i], std::chars_format::general);
				mix_token(acc, buf, static_cast<std::size_t>(ptr - buf), i);
			}
			last = acc;
			do_not_optimize(last);
		}, verify);
	}
	else if (case_idx == 2)
	{
		ref = verify_all_doubles_roundtrip(vals, [](char *buf, std::size_t cap, double d) -> std::size_t {
			int n = std::snprintf(buf, cap, "%.17g", d);
			if (n <= 0 || static_cast<std::size_t>(n) >= cap) std::abort();
			return static_cast<std::size_t>(n);
		});
		return run_timed(warmup, rounds, FLOAT_SHORTEST_N, ref.total_len, [] {}, [&] {
			IntStrCheck acc{};
			char buf[64];
			for (std::size_t i = 0; i < FLOAT_SHORTEST_N; ++i)
			{
				int n = std::snprintf(buf, sizeof(buf), "%.17g", vals[i]);
				mix_token(acc, buf, static_cast<std::size_t>(n), i);
			}
			last = acc;
			do_not_optimize(last);
		}, verify);
	}
	std::abort();
}

// ---------------------------------------------------------------------------
// Group 4: scan-int
// ---------------------------------------------------------------------------
constexpr std::size_t SCAN_INT_N = 10'000'000u;
constexpr char SCAN_INT_PATH[] = "/dev/shm/fio_docs_scan_int.txt";

struct ScanIntFixture
{
	std::size_t bytes{};
	std::uint64_t expected_sum{};
};

ScanIntFixture prepare_scan_int_fixture()
{
	ScanIntFixture fix{};
	fast_io::obuf_file obf(SCAN_INT_PATH);
	for (std::size_t i = 0; i < SCAN_INT_N; ++i)
	{
		auto const v = int_value_at(i);
		fix.expected_sum += v;
		fast_io::io::println(obf, v);
	}
	obf.close();
	struct stat st{};
	if (::stat(SCAN_INT_PATH, &st) != 0) std::abort();
	fix.bytes = static_cast<std::size_t>(st.st_size);
	return fix;
}

CaseResult bench_scan_int(int case_idx, std::size_t warmup, std::size_t rounds)
{
	auto const fix = prepare_scan_int_fixture();
	std::uint64_t last_sum = 0;
	auto verify = [&] {
		if (last_sum != fix.expected_sum)
		{
			std::fprintf(stderr, "scan-int verify mismatch: got %llu, expected %llu\n",
						 static_cast<unsigned long long>(last_sum),
						 static_cast<unsigned long long>(fix.expected_sum));
			std::abort();
		}
	};

	CaseResult res;
	if (case_idx == 0)
	{
		res = run_timed(warmup, rounds, SCAN_INT_N, fix.bytes, [] {}, [&] {
			fast_io::ibuf_file ibf(SCAN_INT_PATH);
			std::uint64_t sum = 0;
			std::uint32_t x = 0;
			for (std::size_t i = 0; i < SCAN_INT_N; ++i)
			{
				fast_io::io::scan(ibf, x);
				sum += x;
			}
			last_sum = sum;
			do_not_optimize(last_sum);
		}, verify);
	}
	else if (case_idx == 1)
	{
		res = run_timed(warmup, rounds, SCAN_INT_N, fix.bytes, [] {}, [&] {
			FILE *fp = std::fopen(SCAN_INT_PATH, "rb");
			if (!fp) std::abort();
			std::uint64_t sum = 0;
			std::uint32_t x = 0;
			for (std::size_t i = 0; i < SCAN_INT_N; ++i)
			{
				if (std::fscanf(fp, "%u", &x) != 1) std::abort();
				sum += x;
			}
			std::fclose(fp);
			last_sum = sum;
			do_not_optimize(last_sum);
		}, verify);
	}
	else if (case_idx == 2)
	{
		res = run_timed(warmup, rounds, SCAN_INT_N, fix.bytes, [] {}, [&] {
			std::ifstream ifs(SCAN_INT_PATH, std::ios::binary);
			if (!ifs) std::abort();
			std::uint64_t sum = 0;
			std::uint32_t x = 0;
			for (std::size_t i = 0; i < SCAN_INT_N; ++i)
			{
				if (!(ifs >> x)) std::abort();
				sum += x;
			}
			last_sum = sum;
			do_not_optimize(last_sum);
		}, verify);
	}
	else if (case_idx == 3)
	{
		res = run_timed(warmup, rounds, SCAN_INT_N, fix.bytes, [] {}, [&] {
			int fd = ::open(SCAN_INT_PATH, O_RDONLY);
			if (fd < 0) std::abort();
			struct stat st{};
			if (::fstat(fd, &st) != 0) std::abort();
			auto const sz = static_cast<std::size_t>(st.st_size);
			std::string buf(sz, '\0');
			std::size_t off = 0;
			while (off < sz)
			{
				ssize_t r = ::read(fd, buf.data() + off, sz - off);
				if (r <= 0)
				{
					if (r < 0 && errno == EINTR) continue;
					std::abort();
				}
				off += static_cast<std::size_t>(r);
			}
			::close(fd);
			char const *p = buf.data();
			char const *const end = p + sz;
			std::uint64_t sum = 0;
			for (std::size_t i = 0; i < SCAN_INT_N; ++i)
			{
				while (p < end && (*p == '\n' || *p == ' ')) ++p;
				std::uint32_t x = 0;
				auto [next_p, ec] = std::from_chars(p, end, x);
				if (ec != std::errc{}) std::abort();
				sum += x;
				p = next_p;
			}
			last_sum = sum;
			do_not_optimize(last_sum);
		}, verify);
	}
	else
	{
		std::abort();
	}
	::unlink(SCAN_INT_PATH);
	return res;
}

// ---------------------------------------------------------------------------
// Group 5: file-copy
// ---------------------------------------------------------------------------
constexpr std::size_t FILE_COPY_BYTES = 256ULL * 1024ULL * 1024ULL;
constexpr char FILE_COPY_SRC[] = "/dev/shm/fio_docs_copy_src.bin";
constexpr char FILE_COPY_DST[] = "/dev/shm/fio_docs_copy_dst.bin";

std::uint64_t prepare_file_copy_src()
{
	int fd = ::open(FILE_COPY_SRC, O_WRONLY | O_CREAT | O_TRUNC, 0644);
	if (fd < 0) std::abort();
	constexpr std::size_t chunk_bytes = 1u << 20;
	std::vector<std::uint64_t> buf(chunk_bytes / sizeof(std::uint64_t));
	std::uint64_t x = 0x123456789ABCDEF0ULL;
	std::uint64_t hash = 14695981039346656037ULL;
	std::size_t written = 0;
	while (written < FILE_COPY_BYTES)
	{
		for (auto &w : buf)
		{
			x += 0x9e3779b97f4a7c15ULL;
			std::uint64_t z = x;
			z = (z ^ (z >> 30u)) * 0xbf58476d1ce4e5b9ULL;
			z = (z ^ (z >> 27u)) * 0x94d049bb133111ebULL;
			w = z ^ (z >> 31u);
		}
		hash = fnv1a_update(hash, buf.data(), chunk_bytes);
		auto const *p = reinterpret_cast<char const *>(buf.data());
		std::size_t off = 0;
		while (off < chunk_bytes)
		{
			ssize_t r = ::write(fd, p + off, chunk_bytes - off);
			if (r <= 0)
			{
				if (r < 0 && errno == EINTR) continue;
				std::abort();
			}
			off += static_cast<std::size_t>(r);
		}
		written += chunk_bytes;
	}
	::close(fd);
	return hash;
}

CaseResult bench_file_copy(int case_idx, std::size_t warmup, std::size_t rounds)
{
	auto const ref_hash = prepare_file_copy_src();
	auto verify = [&] {
		auto const h = hash_file_and_check_size(FILE_COPY_DST, FILE_COPY_BYTES);
		if (h != ref_hash)
		{
			std::fprintf(stderr, "file-copy verify hash mismatch!\n");
			std::abort();
		}
	};

	CaseResult res;
	if (case_idx == 0)
	{
		res = run_timed(warmup, rounds, 1u, FILE_COPY_BYTES, [] { ::unlink(FILE_COPY_DST); }, [&] {
			fast_io::native_file fin(FILE_COPY_SRC, fast_io::open_mode::in);
			fast_io::native_file fout(FILE_COPY_DST, fast_io::open_mode::out | fast_io::open_mode::trunc);
			auto r = fast_io::io::transmit(fin, fout);
			if (r.transmitted != FILE_COPY_BYTES) std::abort();
		}, verify);
	}
	else if (case_idx == 1)
	{
		res = run_timed(warmup, rounds, 1u, FILE_COPY_BYTES, [] { ::unlink(FILE_COPY_DST); }, [&] {
			int in_fd = ::open(FILE_COPY_SRC, O_RDONLY);
			int out_fd = ::open(FILE_COPY_DST, O_WRONLY | O_CREAT | O_TRUNC, 0644);
			if (in_fd < 0 || out_fd < 0) std::abort();
			std::array<char, 65536> buf;
			for (;;)
			{
				ssize_t rd = ::read(in_fd, buf.data(), buf.size());
				if (rd < 0)
				{
					if (errno == EINTR) continue;
					std::abort();
				}
				if (rd == 0) break;
				ssize_t off = 0;
				while (off < rd)
				{
					ssize_t wr = ::write(out_fd, buf.data() + off, static_cast<std::size_t>(rd - off));
					if (wr <= 0)
					{
						if (wr < 0 && errno == EINTR) continue;
						std::abort();
					}
					off += wr;
				}
			}
			::close(in_fd);
			::close(out_fd);
		}, verify);
	}
	else if (case_idx == 2)
	{
		res = run_timed(warmup, rounds, 1u, FILE_COPY_BYTES, [] { ::unlink(FILE_COPY_DST); }, [&] {
			std::filesystem::copy_file(FILE_COPY_SRC, FILE_COPY_DST,
									   std::filesystem::copy_options::overwrite_existing);
		}, verify);
	}
	else
	{
		std::abort();
	}
	::unlink(FILE_COPY_SRC);
	::unlink(FILE_COPY_DST);
	return res;
}

// ---------------------------------------------------------------------------
// Group 6: pwrite-records
// ---------------------------------------------------------------------------
constexpr std::size_t PWRITE_N = 1'000'000u;
constexpr std::size_t PWRITE_REC_WIDTH = 32u;
constexpr std::size_t PWRITE_FILE_BYTES = PWRITE_N * PWRITE_REC_WIDTH;
constexpr char PWRITE_PATH[] = "/dev/shm/fio_docs_pwrite.dat";

inline std::size_t pwrite_slot(std::size_t i) noexcept
{
	return (i * 7919u) % PWRITE_N;
}

inline std::uint64_t pwrite_payload(std::size_t i) noexcept
{
	return static_cast<std::uint64_t>(i) * 0x9e3779b97f4a7c15ULL ^ 0x5a5a5a5a5a5a5a5aULL;
}

std::uint64_t compute_pwrite_ref_hash()
{
	std::vector<char> img(PWRITE_FILE_BYTES, '\0');
	for (std::size_t i = 0; i < PWRITE_N; ++i)
	{
		auto const slot = pwrite_slot(i);
		auto const off = slot * PWRITE_REC_WIDTH;
		char rec[64];
		int n = std::snprintf(rec, sizeof(rec), "REC|%08x|%016llx|!\n",
							  static_cast<unsigned>(i),
							  static_cast<unsigned long long>(pwrite_payload(i)));
		if (n != static_cast<int>(PWRITE_REC_WIDTH)) std::abort();
		std::memcpy(img.data() + off, rec, PWRITE_REC_WIDTH);
	}
	std::uint64_t h = 14695981039346656037ULL;
	return fnv1a_update(h, img.data(), img.size());
}

void prepare_pwrite_file()
{
	int fd = ::open(PWRITE_PATH, O_RDWR | O_CREAT | O_TRUNC, 0644);
	if (fd < 0) std::abort();
	if (::ftruncate(fd, static_cast<off_t>(PWRITE_FILE_BYTES)) != 0) std::abort();
	::close(fd);
}

CaseResult bench_pwrite_records(int case_idx, std::size_t warmup, std::size_t rounds)
{
	auto const ref_hash = compute_pwrite_ref_hash();
	auto verify = [&] {
		auto const h = hash_file_and_check_size(PWRITE_PATH, PWRITE_FILE_BYTES);
		if (h != ref_hash)
		{
			std::fprintf(stderr, "pwrite-records verify hash mismatch!\n");
			std::abort();
		}
	};

	CaseResult res;
	if (case_idx == 0)
	{
		res = run_timed(warmup, rounds, PWRITE_N, PWRITE_FILE_BYTES, prepare_pwrite_file, [&] {
			fast_io::native_file nf(PWRITE_PATH, fast_io::open_mode::in | fast_io::open_mode::out);
			for (std::size_t i = 0; i < PWRITE_N; ++i)
			{
				auto const off = static_cast<fast_io::intfpos_t>(pwrite_slot(i) * PWRITE_REC_WIDTH);
				auto const end_off = fast_io::io::pprint(
					nf, off, "REC|",
					fast_io::mnp::hex<false, true>(static_cast<std::uint32_t>(i)), "|",
					fast_io::mnp::hex<false, true>(pwrite_payload(i)), "|!\n");
				if (end_off != off + static_cast<fast_io::intfpos_t>(PWRITE_REC_WIDTH)) std::abort();
			}
		}, verify);
	}
	else if (case_idx == 1)
	{
		res = run_timed(warmup, rounds, PWRITE_N, PWRITE_FILE_BYTES, prepare_pwrite_file, [&] {
			int fd = ::open(PWRITE_PATH, O_RDWR);
			if (fd < 0) std::abort();
			char rec[64];
			for (std::size_t i = 0; i < PWRITE_N; ++i)
			{
				auto const off = static_cast<off_t>(pwrite_slot(i) * PWRITE_REC_WIDTH);
				int n = std::snprintf(rec, sizeof(rec), "REC|%08x|%016llx|!\n",
									  static_cast<unsigned>(i),
									  static_cast<unsigned long long>(pwrite_payload(i)));
				if (n != static_cast<int>(PWRITE_REC_WIDTH)) std::abort();
				ssize_t w = ::pwrite(fd, rec, PWRITE_REC_WIDTH, off);
				if (w != static_cast<ssize_t>(PWRITE_REC_WIDTH)) std::abort();
			}
			::close(fd);
		}, verify);
	}
	else
	{
		std::abort();
	}
	::unlink(PWRITE_PATH);
	return res;
}

void print_list_json()
{
	std::puts(R"json({
  "groups": [
    {
      "id": "print-int",
      "unit": "ns/op",
      "lowerIsBetter": true,
      "cases": [
        { "idx": 0, "lib": "fast_io", "label": "fast_io::obuf_file + io::println" },
        { "idx": 1, "lib": "stdio", "label": "std::fprintf" },
        { "idx": 2, "lib": "iostream", "label": "std::ofstream <<" },
        { "idx": 3, "lib": "std", "label": "std::format_to + std::fwrite" }
      ]
    },
    {
      "id": "int-to-string",
      "unit": "ns/op",
      "lowerIsBetter": true,
      "cases": [
        { "idx": 0, "lib": "fast_io", "label": "fast_io::print_reserve_define" },
        { "idx": 1, "lib": "fast_io", "label": "fast_io::concat_std" },
        { "idx": 2, "lib": "std", "label": "std::to_chars" },
        { "idx": 3, "lib": "std", "label": "std::to_string" },
        { "idx": 4, "lib": "stdio", "label": "std::snprintf" }
      ]
    },
    {
      "id": "float-shortest",
      "unit": "ns/op",
      "lowerIsBetter": true,
      "cases": [
        { "idx": 0, "lib": "fast_io", "label": "fast_io::io::print (obuffer_view)" },
        { "idx": 1, "lib": "std", "label": "std::to_chars (general)" },
        { "idx": 2, "lib": "stdio", "label": "std::snprintf (%.17g)" }
      ]
    },
    {
      "id": "scan-int",
      "unit": "ns/op",
      "lowerIsBetter": true,
      "cases": [
        { "idx": 0, "lib": "fast_io", "label": "fast_io::ibuf_file + io::scan" },
        { "idx": 1, "lib": "stdio", "label": "std::fscanf" },
        { "idx": 2, "lib": "iostream", "label": "std::ifstream >>" },
        { "idx": 3, "lib": "std", "label": "std::from_chars (full buffer)" }
      ]
    },
    {
      "id": "file-copy",
      "unit": "GiB/s",
      "lowerIsBetter": false,
      "cases": [
        { "idx": 0, "lib": "fast_io", "label": "fast_io::io::transmit (native_file)" },
        { "idx": 1, "lib": "posix", "label": "POSIX ::read / ::write (64 KiB)" },
        { "idx": 2, "lib": "std", "label": "std::filesystem::copy_file" }
      ]
    },
    {
      "id": "pwrite-records",
      "unit": "ns/op",
      "lowerIsBetter": true,
      "cases": [
        { "idx": 0, "lib": "fast_io", "label": "fast_io::io::pprint (native_file)" },
        { "idx": 1, "lib": "posix", "label": "std::snprintf + ::pwrite" }
      ]
    }
  ]
})json");
}

} // namespace

int main(int argc, char **argv)
{
	std::string_view group;
	int case_idx = -1;
	std::size_t warmup = 1;
	std::size_t rounds = 15;
	bool list_mode = false;

	for (int i = 1; i < argc; ++i)
	{
		std::string_view arg(argv[i]);
		if (arg == "--list")
		{
			list_mode = true;
		}
		else if (arg == "--group" && i + 1 < argc)
		{
			group = argv[++i];
		}
		else if (arg == "--case" && i + 1 < argc)
		{
			case_idx = std::atoi(argv[++i]);
		}
		else if (arg == "--warmup" && i + 1 < argc)
		{
			warmup = static_cast<std::size_t>(std::strtoull(argv[++i], nullptr, 10));
		}
		else if (arg == "--rounds" && i + 1 < argc)
		{
			rounds = static_cast<std::size_t>(std::strtoull(argv[++i], nullptr, 10));
		}
		else
		{
			std::fprintf(stderr, "Unknown argument: %s\n", argv[i]);
			return 2;
		}
	}

	if (list_mode)
	{
		print_list_json();
		return 0;
	}

	if (group.empty() || case_idx < 0 || rounds == 0)
	{
		std::fprintf(stderr, "Usage: %s --list | --group <id> --case <idx> [--warmup N] [--rounds N]\n", argv[0]);
		return 2;
	}

	CaseResult res;
	if (group == "print-int")
	{
		res = bench_print_int(case_idx, warmup, rounds);
	}
	else if (group == "int-to-string")
	{
		res = bench_int_to_string(case_idx, warmup, rounds);
	}
	else if (group == "float-shortest")
	{
		res = bench_float_shortest(case_idx, warmup, rounds);
	}
	else if (group == "scan-int")
	{
		res = bench_scan_int(case_idx, warmup, rounds);
	}
	else if (group == "file-copy")
	{
		res = bench_file_copy(case_idx, warmup, rounds);
	}
	else if (group == "pwrite-records")
	{
		res = bench_pwrite_records(case_idx, warmup, rounds);
	}
	else
	{
		std::fprintf(stderr, "Unknown group: %.*s\n", static_cast<int>(group.size()), group.data());
		return 2;
	}

	std::printf("{\"group\":\"%.*s\",\"case\":%d,\"ops\":%zu,\"bytes\":%zu,\"elapsed_ns\":[",
				static_cast<int>(group.size()), group.data(), case_idx, res.ops, res.bytes);
	for (std::size_t i = 0; i < res.elapsed_ns.size(); ++i)
	{
		if (i > 0) std::putchar(',');
		std::printf("%llu", static_cast<unsigned long long>(res.elapsed_ns[i]));
	}
	std::puts("]}");
	return 0;
}
