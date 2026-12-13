#include <fast_io_crypto/secure/x448.h>
#include <cstdlib>

namespace
{
/** @brief Decodes the 56-byte RFC 7748 wire values. */
consteval fast_io::secure::x448_public_key vector(char const (&source)[113])
{
	fast_io::secure::x448_public_key output{};
	auto digit = [](char c) { return static_cast<unsigned>(c <= '9' ? c - '0' : c - 'a' + 10); };
	for (std::size_t i{}; i != output.size(); ++i)
	{
		output[i] = static_cast<std::byte>(digit(source[2u * i]) * 16u + digit(source[2u * i + 1u]));
	}
	return output;
}

/** @brief Raises a test failure independently of NDEBUG. */
void check(bool valid)
{
	if (!valid) { std::abort(); }
}

/** @brief Confirms the throwing interface rejects a small-order peer without changing output. */
void check_peer_error(fast_io::secure::x448_private_key const &key, fast_io::secure::x448_public_key &result)
{
	using namespace fast_io::secure;
	auto const expected{result};
#if defined(__HERBCEPTIONS__)
	try { key.agree(x448_public_key{}, result); }
	catch throws (::std::error error)
	{
		check(error.equivalent(errc::peer_identity) && result == expected);
		return;
	}
	check(false);
#elif defined(__cpp_exceptions)
	try { key.agree(x448_public_key{}, result); }
	catch (::fast_io::error error)
	{
		check(equivalent_define(::fast_io::error_type<errc>, error, errc::peer_identity) && result == expected);
		return;
	}
	check(false);
#else
	check(!key.try_agree(x448_public_key{}, result) && result == expected);
#endif
}
}

int main()
{
	using fast_io::secure::x448_private_key;
	using fast_io::secure::x448_public_key;
	constexpr auto alice{vector(
		"9a8f4925d1519f5775cf46b04b5800d4ee9ee8bae8bc5565d498c28d"
		"d9c9baf574a9419744897391006382a6f127ab1d9ac2d8c0a598726b")};
	constexpr auto public_alice{vector(
		"9b08f7cc31b7e3e67d22d5aea121074a273bd2b83de09c63faa73d2c"
		"22c5d9bbc836647241d953d40c5b12da88120d53177f80e532c41fa0")};
	constexpr auto public_bob{vector(
		"3eb7a829b0cd20f5bcfc0b599b6feccf6da4627107bdb0d4f345b430"
		"27d8b972fc3e34fb4232a13ca706dcb57aec3dae07bdc1c67bf33609")};
	constexpr auto shared{vector(
		"07fff4181ac6cc95ec1c16a94a0f74d12da232ce40a77552281d282b"
		"b60c0b56fd2464c335543936521c24403085d59a449a5037514a879d")};

	check(x448_private_key::public_from_scalar(alice) == public_alice);
	x448_private_key key{alice};
	x448_public_key result;
	check(key.try_agree(public_bob, result) && result == shared);
	check_peer_error(key, result);

	// RFC 7748 permits noncanonical u. This encoding represents the base point modulo p.
	x448_public_key noncanonical{vector(
		"04000000000000000000000000000000000000000000000000000000"
		"ffffffffffffffffffffffffffffffffffffffffffffffffffffffff")};
	check(key.try_agree(noncanonical, result) && result == public_alice);
	x448_private_key moved{std::move(key)};
	check(!key.try_agree(public_bob, result) && result == public_alice);
	check(moved.try_agree(public_bob, result) && result == shared);
}
