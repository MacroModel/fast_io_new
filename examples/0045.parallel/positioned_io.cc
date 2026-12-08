#include <fast_io.h>
#include <algorithm>
#include <array>
#include <cstddef>

namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

int main()
{
	fast_io::parallel::work_stealing_pool pool{4};
	std::array<std::byte, 65536> source;
	source.fill(std::byte{0x2a});
	std::array<std::byte, 4 * source.size()> destination{};
	fast_io::byte_oregion_view out{destination.data(), destination.size()};

	::fast_io::operations::rwrite_all(out, mnp::beg(0u), source.data(), source.size());
	::fast_io::operations::rwrite_all(mnp::async(out), mnp::beg(source.size()), source.data(), source.size()).get();
	::fast_io::operations::rwrite_all(mnp::parallel(pool, out), mnp::beg(2 * source.size()), source.data(), source.size());
	::fast_io::operations::rwrite_all(mnp::async(mnp::parallel(pool, out)), mnp::beg(3 * source.size()), source.data(), source.size()).get();
	return !std::ranges::all_of(destination, [](std::byte b) { return b == std::byte{0x2a}; });
}
