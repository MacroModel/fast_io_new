#include <fast_io.h>
#include <fast_io_device.h>
#include <array>
#include <cstdint>
#include <string_view>

namespace ax = fast_io::async;
namespace par = fast_io::parallel;
namespace io = fast_io::io;
namespace mnp = fast_io::mnp;

ax::task<void> sort_and_write(par::work_stealing_pool &pool, fast_io::native_file &out,
							  std::array<std::uint_least32_t, 65536> &values)
{
	auto largest{co_await ax::invoke([&] {
		par::parallel_sort(pool, values.begin(), values.end());
		return values.back();
	})};
	co_await io::pprint(mnp::async(out), mnp::beg(0), largest);
}

int main()
{
	par::work_stealing_pool pool{4};
	fast_io::native_file file{fast_io::io_temp};
	std::array<std::uint_least32_t, 65536> values;
	for (std::size_t i{}; i != values.size(); ++i)
	{
		values[i] = static_cast<std::uint_least32_t>(values.size() - i);
	}
	sort_and_write(pool, file, values).get();
	char text[5];
	::fast_io::operations::pread_all(file, mnp::beg(0), text, sizeof text);
	return std::string_view(text, sizeof text) != "65536" || values.front() != 1;
}
