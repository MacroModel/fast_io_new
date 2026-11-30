#include <fast_io.h>
#include <cstdlib>

namespace
{
namespace ax = fast_io::async;
namespace details = ax::details;

struct wire
{
	using input_char_type = char;
	using output_char_type = char;
	unsigned submissions{};
};

struct request
{
	wire &stream;
	std::size_t bytes;
	bool await_ready() const noexcept
	{
		return false;
	}
	bool await_suspend(std::coroutine_handle<>) noexcept
	{
		++stream.submissions;
		return false;
	}
	// An overload used by the provider's own scheduler has independent semantics.
	template <typename A, typename B>
	bool await_suspend(std::coroutine_handle<>, A, B) noexcept
	{
		std::abort();
	}
	ax::byte_completion await_resume() const noexcept
	{
		return {bytes, {}};
	}
};
request async_write_some_define(wire &out, std::byte const *, std::size_t n) noexcept
{
	return {out, n};
}
request async_read_some_define(wire &in, std::byte *, std::size_t n) noexcept
{
	return {in, n};
}
struct selected
{
	static constexpr bool selects(std::size_t) noexcept
	{
		return true;
	}
};
} // namespace
int main()
{
	wire device;
	std::byte data[3]{};
	details::file_activity activity{};
	details::write_layer<selected, 0, details::layer_action::write>(device, data, 3, activity).get();
	if (details::read_layer<selected, 0>(device, data, 3, activity).get() != 3 || device.submissions != 2)
	{
		std::abort();
	}
}
