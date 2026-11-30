#include <fast_io.h>
#include <cstdlib>

namespace fixture
{
namespace fio = fast_io;

using input = fio::ibuffer_view;
using output = fio::obuffer_view;
using duplex = fio::native_io_observer;
using eol = fio::trsc::crlf_to_lf;
using input_factory = decltype(fio::make_itranscoder(std::declval<input &>(), eol{})) (*)(input &, eol &&);
using output_factory = decltype(fio::make_otranscoder(std::declval<output &>(), eol{})) (*)(output &, eol &&);
using duplex_factory = decltype(fio::make_iotranscoder(std::declval<duplex &>(), eol{}, eol{})) (*)(duplex &, eol &&, eol &&);
static_assert(requires { static_cast<input_factory>(&fio::make_itranscoder<void, input &, eol>); });
static_assert(requires { static_cast<output_factory>(&fio::make_otranscoder<void, output &, eol>); });
static_assert(requires { static_cast<duplex_factory>(&fio::make_iotranscoder<void, void, duplex &, eol, eol>); });
using capacity = fio::transcode_buffer_capacity<7, 5, 3>;
static_assert(std::same_as<decltype(fio::make_itranscoder<void, input &, eol, capacity>(std::declval<input &>(), eol{})),
						   decltype(fio::make_itranscoder(std::declval<input &>(), eol{}, capacity{}))>);

struct sink
{
	using output_char_type = char;
	char byte{};
};
sink &output_stream_ref_define(sink &out) noexcept
{
	return out;
}
void write_all_overflow_define(sink &out, char const *p, char const *) noexcept
{
	out.byte = *p;
}

// The ordinary exact-count fallback does not consult this provider-specific protocol.
template <typename Source>
auto status_transmit_all_define(sink &, Source &source, fio::uintfpos_t n)
{
	return source.transfer_to_device(n);
}

struct engine
{
	fio::transcode_stage_witness const *proof{};
};
struct strategy
{};
struct scope
{
	engine &second;
	scope(engine &value, fio::transcode_stage_witness &proof) noexcept : second(value)
	{
		second.proof = &proof;
	}
	scope(scope const &) = delete;
	~scope()
	{
		second.proof = nullptr;
	}
};
constexpr auto transcode_stage_composition_define(fio::transcode_reserve_t<engine>, fio::transcode_reserve_t<engine>) noexcept
{
	return fio::io_type<strategy>;
}
scope const transcode_stage_compose_define(fio::io_type_t<strategy>, engine &, engine &second, fio::transcode_stage_witness &proof) noexcept
{
	return {second, proof};
}

struct detached
{
	engine stage;
	friend auto transcode_stage_projection_define(std::false_type, detached &&child) noexcept
	{
		return fio::transcode_stage_projection<detached, engine>{child, child.stage, true};
	}
};

// Projecting this by-value child would retain a reference to a destroyed temporary.
detached transcode_stage_child_define(std::false_type, sink &) noexcept
{
	std::abort();
}

template <bool Input>
struct endpoint
{
	using owner = std::conditional_t<Input, input, sink>;
	owner &ref;
	engine &stage;
	bool observed{};
	friend auto transcode_stage_projection_define(std::bool_constant<Input>, endpoint &&h) noexcept
	{
		return fio::transcode_stage_projection<owner, engine>{h.ref, h.stage, true, &h.observed};
	}
	friend auto input_stream_ref_define(endpoint &h) noexcept
		requires Input
	{
		return fio::operations::input_stream_ref(h.ref);
	}
	friend auto &output_stream_ref_define(endpoint &h) noexcept
		requires(!Input)
	{
		return h.ref;
	}
};
} // namespace fixture

int main()
{
	using namespace fixture;
	char const data[]{'z'};
	input in{data, data + 1};
	sink out;
	fio::operations::transmit_all(out, in, 1u);
	if (out.byte != 'z')
	{
		std::abort();
	}
	engine first, second;
	endpoint<true> source{in, first};
	endpoint<false> dest{out, second};
	{
		auto plan{fio::details::prepare_transcode_transfer<false>(std::move(source), std::move(dest))};
		if (!second.proof || !second.proof->exclusive())
		{
			std::abort();
		}
		dest.observed = true;
		if (second.proof->exclusive())
		{
			std::abort();
		}
	}
	if (second.proof)
	{
		std::abort();
	}
}
