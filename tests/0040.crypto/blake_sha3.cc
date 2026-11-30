/** @file @brief Known-answer tests for SHA-3, SHAKE and the BLAKE hash families. */
#include <fast_io_crypto/primitives.h>
#include <array>

namespace
{
using byte = ::std::byte;

/** @brief Decodes an exact-length hexadecimal known-answer vector. */
template <::std::size_t N>
constexpr auto hex(char const (&text)[N]) noexcept
{
	static_assert(N % 2u == 1u);
	::std::array<::std::byte, N / 2u> result{};
	auto const digit = [](char c) { return static_cast<unsigned>(c <= '9' ? c - '0' : c - 'a' + 10); };
	for (::std::size_t i{}; i != result.size(); ++i)
	{
		result[i] = static_cast<::std::byte>(16u * digit(text[2u * i]) + digit(text[2u * i + 1u]));
	}
	return result;
}

/** @brief Hashes a split message and compares the exact digest with an independent answer. */
template <typename Hash, ::std::size_t Size, ::std::size_t Digest>
constexpr bool check(Hash &hash, ::std::array<byte, Size> const &message,
	::std::array<byte, Digest> const &expected) noexcept
{
	static_assert(Hash::digest_size == Digest);
	auto const first{message.data()};
	hash.update(first, first + Size / 2u);
	hash.update(first + Size / 2u, first + Size);
	hash.do_final();
	hash.do_final();
	::std::array<byte, Digest> result{};
	hash.digest_to_byte_ptr(result.data());
	return result == expected;
}

/** @brief Tests fixed-output unkeyed hashes during constant evaluation and at runtime. */
constexpr bool fixed_answers() noexcept
{
	constexpr auto message{hex("616263")};
	::fast_io::blake2b_context blake2b;
	::fast_io::blake2s_context blake2s;
	::fast_io::sha3_224_context sha3_224;
	::fast_io::sha3_256_context sha3_256;
	::fast_io::sha3_384_context sha3_384;
	::fast_io::sha3_512_context sha3_512;
	return check(blake2b, message, hex("ba80a53f981c4d0d6a2797b69f12f6e94c212f14685ac4b74b12bb6fdbffa2d1"
		"7d87c5392aab792dc252d5de4533cc9518d38aa8dbf1925ab92386edd4009923")) &&
		check(blake2s, message, hex("508c5e8c327c14e2e1a72ba34eeb452f37458b209ed63a294d999b4c86675982")) &&
		check(sha3_224, message, hex("e642824c3f8cf24ad09234ee7d3c766fc9a3a5168d0c94ad73b46fdf")) &&
		check(sha3_256, message, hex("3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532")) &&
		check(sha3_384, message, hex("ec01498288516fc926459f58e2c6ad8df9b473cb0fc08c2596da7cf0e49be4b2"
		"98d88cea927ac7f539f1edf228376d25")) &&
		check(sha3_512, message, hex("b751850b1a57168a5693cd924b6b096e08f621827444f70d884f5d0240d2712e"
		"10e116e9192af3c91a7ec57647e3934057340b4cf408d5a56592f8274eec53f0"));
}

/** @brief Tests keyed BLAKE2 initialization, stripe routing and reset with published vectors. */
bool blake2_trees() noexcept
{
	constexpr auto key{hex("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f")};
	constexpr auto message{hex("00")};
	::fast_io::blake2sp_mac_context<32, 32> sp{key};
	::fast_io::blake2bp_context bp;
	::fast_io::blake2s_mac_context<32, 32> s{key};
	auto const first{
		check(sp, message, hex("40578ffa52bf51ae1866f4284d3a157fc1bcd36ac13cbdcb0377e4d0cd0b6603")) &&
		check(bp, message, hex("a139280e72757b723e6473d5be59f36e9d50fc5cd7d4585cbc09804895a36c52"
		"1242fb2789f85cb9e35491f31d4a6952f9d8e097aef94fa1ca0b12525721f03d")) &&
		check(s, message, hex("40d15fee7c328830166ac3f918650f807e7e01e177258cdc0a39b11f598066f1"))};
	sp.reset(key);
	return first && check(sp, message, hex("40578ffa52bf51ae1866f4284d3a157fc1bcd36ac13cbdcb0377e4d0cd0b6603"));
}

/** @brief Compares striped BLAKE2 paths with independently generated tree digests. */
bool blake2_stripes() noexcept
{
	::std::array<byte, 4133> message;
	for (::std::size_t i{}; i != message.size(); ++i) { message[i] = static_cast<byte>(i % 251u); }
	::fast_io::blake2bp_context bp;
	::fast_io::blake2sp_context sp;
	constexpr auto expected_bp{hex("4168828ccbeb8170dca51fcbb9d77383fa81f2396fced6f410513858bc9f9980"
		"d8d1d1d55e0fba94f48469c07d3cc0ec4cb419d5389a44c3848ed1e269571c28")};
	constexpr auto expected_sp{hex("e4b6bb3e3d714cccb07525dde7a4f0ef4641498f5ac9d44f3407396fd479614a")};
	if (!check(bp, message, expected_bp) || !check(sp, message, expected_sp)) { return false; }

	// A complete first stripe stays pending in every leaf until the next update.
	bp.reset();
	bp.update(message.data(), message.data() + 512u);
	bp.update(message.data() + 512u, message.data() + message.size());
	bp.do_final();
	::std::array<byte, expected_bp.size()> actual;
	bp.digest_to_byte_ptr(actual.data());
	return actual == expected_bp;
}

/** @brief Tests an exact BLAKE3 subtree and a seek that crosses an XOF output block. */
bool blake3_exact_subtree() noexcept
{
	::std::array<byte, 8192> message;
	for (::std::size_t i{}; i != message.size(); ++i) { message[i] = static_cast<byte>(i % 251u); }
	::fast_io::blake3_context hash;
	hash.update(message.data(), message.data() + message.size());
	hash.do_final();
	constexpr auto expected{hex("aae792484c8efe4f19e2ca7d371d8c467ffb10748d8a5a1ae579948f718a2a63"
		"5fe51a27db045a567c1ad51be5aa34c01c6651c4d9b5b5ac5d0fd58cf18dd61a"
		"47778566b797a8c67df7b1d60b97b19288d2d877bb2df417ace009dcb0241ca1"
		"257d62712b6a4043b4ff33f690d849da91ea3bf711ed583cb7b7a7da2839ba71"
		"309bbf")};
	::std::array<byte, expected.size()> output;
	hash.squeeze(output.data(), output.data() + 63);
	hash.squeeze(output.data() + 63, output.data() + output.size());
	::std::array<byte, 70> middle;
	hash.read_at(61, middle.data(), middle.data() + middle.size());
	if (output != expected) { return false; }
	for (::std::size_t i{}; i != middle.size(); ++i)
	{
		if (middle[i] != expected[i + 61u]) { return false; }
	}
	hash.reset();
	hash.update(message.data(), message.data() + message.size());
	hash.do_final();
	hash.squeeze(output.data(), output.data() + output.size());
	return output == expected;
}

/** @brief Exercises a sixteen-chunk batch both at EOF and followed by a partial chunk. */
bool blake3_wide_batch() noexcept
{
	::std::array<byte, 16385> message;
	for (::std::size_t i{}; i != message.size(); ++i) { message[i] = static_cast<byte>((73u * i + i / 97u) & 255u); }
	constexpr auto exact{hex("bbd443fe053168c857b6433f76b55b6d0eacdd0695e619f269700df29ac77559")};
	constexpr auto trailing{hex("32edf44a47190da4cd7c5f618becfebddc9cf4b77671245b5576f01d96dc8bdd")};
	::fast_io::blake3_context hash;
	::std::array<byte, 32> result;
	auto const first{message.data()};
	hash.update(first, first + 16384);
	hash.do_final();
	hash.digest_to_byte_ptr(result.data());
	if (result != exact) { return false; }
	hash.reset();
	hash.update(first, first + 16384);
	hash.update(first + 16384, first + message.size());
	hash.do_final();
	hash.digest_to_byte_ptr(result.data());
	return result == trailing;
}

/** @brief Checks that separate SHAKE reads preserve the byte cursor across the rate boundary. */
bool shake_boundary() noexcept
{
	::fast_io::shake128_context shake;
	constexpr auto message{hex("616263")};
	shake.update(message.data(), message.data() + message.size());
	constexpr auto expected{hex("5881092dd818bf5cf8a3ddb793fbcba74097d5c526a6d35f97b83351940f2cc8"
		"44c50af32acd3f2cdd066568706f509bc1bdde58295dae3f891a9a0fca578378"
		"9a41f8611214ce612394df286a62d1a2252aa94db9c538956c717dc2bed4f232"
		"a0294c857c730aa16067ac1062f1201fb0d377cfb9cde4c63599b27f3462bba4"
		"a0ed296c801f9ff7f57302bb3076ee145f97a32ae68e76ab66c48d51675bd49a"
		"cc29082f5647584e6aa01b3f5af057")};
	::std::array<byte, expected.size()> output;
	shake.squeeze(output.data(), output.data() + 167);
	shake.squeeze(output.data() + 167, output.data() + output.size());
	return output == expected;
}
} // namespace

static_assert(fixed_answers());

int main()
{
	return !(fixed_answers() && blake2_trees() && blake2_stripes() && blake3_exact_subtree() && blake3_wide_batch() && shake_boundary());
}
