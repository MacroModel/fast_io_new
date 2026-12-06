#include <fast_io.h>
#include <cstddef>
#include <cstdint>

namespace par = fast_io::parallel;

std::uint_least64_t sum_on_workers(par::work_stealing_pool &pool, std::size_t count)
{
	return par::parallel_reduce(
		pool, par::blocked_range<std::size_t>{0, count, 2048}, std::uint_least64_t{},
		[](std::size_t first, std::size_t last, std::uint_least64_t sum) noexcept {
			for (auto i{first}; i != last; ++i)
			{
				sum += i;
			}
			return sum;
		},
		[](std::uint_least64_t a, std::uint_least64_t b) noexcept { return a + b; });
}

int main()
{
	par::work_stealing_pool pool{4};
	auto const sum{sum_on_workers(pool, 100000)};
	fast_io::io::println(sum);
	return sum != 4999950000ull;
}
