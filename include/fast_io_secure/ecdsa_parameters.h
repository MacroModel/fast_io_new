#pragma once

#include "number_theory.h"
#include "key_material.h"

namespace fast_io::secure
{
/** @brief Selects a NIST prime-order short-Weierstrass group. */
enum class ecdsa_curve : unsigned char { p256, p384, p521 };

namespace details
{
template <ecdsa_curve Curve> struct ecdsa_parameters;

/** @brief Supplies the published NIST field, order and generator. */
template <>
struct ecdsa_parameters<ecdsa_curve::p256>
{
	static inline constexpr ::std::size_t bits{256}, bytes{32};
	static inline constexpr ::std::size_t hash_block_size{64};
	using hash = ::fast_io::sha256_context;
	static inline constexpr auto prime{nat_hex<bits>(u8"ffffffff00000001000000000000000000000000ffffffffffffffffffffffff")};
	static inline constexpr auto order{nat_hex<bits>(u8"ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551")};
	static inline constexpr auto coefficient{nat_hex<bits>(u8"5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b")};
	static inline constexpr auto gx{nat_hex<bits>(u8"6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296")};
	static inline constexpr auto gy{nat_hex<bits>(u8"4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")};

	// Column generators 2^(j * ceil(bits / 4)) G for j = 1, 2 and 3.
	static inline constexpr crypto_uint<bits> comb_x[3]{
		nat_hex<bits>(u8"0fa822bc2811aaa58492592e326e25de29493baaad651f7e90e75cb48e14db63"),
		nat_hex<bits>(u8"447d739beedb5e67fb982fd588c6766efc35ff7dc297eac357c84fc9d789bd85"),
		nat_hex<bits>(u8"a6d39677a78492762736ff8344315fc596439591a3c6b94a6cf20ffb313728be")};
	static inline constexpr crypto_uint<bits> comb_y[3]{
		nat_hex<bits>(u8"bff44ae8f5dba80d6f4ad4bcb3df188b34b1a65050fe82f5e41124545f462ee7"),
		nat_hex<bits>(u8"2d4825ab834131eee12e9d953a4aaff73d349b95a7fae5000c7e33c972e25b32"),
		nat_hex<bits>(u8"674f84749b0b881666b8babd2d27ecdf824a920c2284059bf2bab833c357f5f4")};
};

/** @brief Supplies the published NIST field, order and generator. */
template <>
struct ecdsa_parameters<ecdsa_curve::p384>
{
	static inline constexpr ::std::size_t bits{384}, bytes{48};
	static inline constexpr ::std::size_t hash_block_size{128};
	using hash = ::fast_io::sha384_context;
	static inline constexpr auto prime{nat_hex<bits>(u8"fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe"
		u8"ffffffff0000000000000000ffffffff")};
	static inline constexpr auto order{nat_hex<bits>(u8"ffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf"
		u8"581a0db248b0a77aecec196accc52973")};
	static inline constexpr auto coefficient{nat_hex<bits>(u8"b3312fa7e23ee7e4988e056be3f82d19181d9c6efe8141120314088f5013875a"
		u8"c656398d8a2ed19d2a85c8edd3ec2aef")};
	static inline constexpr auto gx{nat_hex<bits>(u8"aa87ca22be8b05378eb1c71ef320ad746e1d3b628ba79b9859f741e082542a38"
		u8"5502f25dbf55296c3a545e3872760ab7")};
	static inline constexpr auto gy{nat_hex<bits>(u8"3617de4a96262c6f5d9e98bf9292dc29f8f41dbd289a147ce9da3113b5f0b8c0"
		u8"0a60b1ce1d7e819d7a431d7c90ea0e5f")};

	// Column generators 2^(j * ceil(bits / 4)) G for j = 1, 2 and 3.
	static inline constexpr crypto_uint<bits> comb_x[3]{
		nat_hex<bits>(u8"f532389a060cbd1bd6e98b0d37ca7abc4360390918141b1a4b58808b3f8686a9"
			u8"2c3e0c91558717db39c1b328d8ee21c9"),
		nat_hex<bits>(u8"c19e0b4c800119c440f7f9e706421279b42a31af8a3e297ddb2987894d10ddea"
			u8"ba065458a4f52d78a628b09aaa03bd53"),
		nat_hex<bits>(u8"b2d1055817cbaa12211905035f4972d7097da395a23096863d8b29dbd08848c2"
			u8"f33a450ad156f761e4bfc2c04905ca71")};
	static inline constexpr crypto_uint<bits> comb_y[3]{
		nat_hex<bits>(u8"b9d2852cc3b38e696f04caa2de3a82babd22cfb2a2124163bc40ce5abe643603"
			u8"31ea31b1085a4e9a7a7e183923d86ecd"),
		nat_hex<bits>(u8"16f3fdbf0356b301e5a0191d1f5b77f6577a30eae3567af9c1c7cad135f6ebf2"
			u8"af68aa6de639d858822d0fc5e6c88c41"),
		nat_hex<bits>(u8"354cd872c3c6cbd2237c0dba3cfd056bf82be8f52e6236c09b475d744ecf1a68"
			u8"e87ab07c6924666fddcebb55753ee324")};
};

/** @brief Supplies the published NIST field, order and generator. */
template <>
struct ecdsa_parameters<ecdsa_curve::p521>
{
	static inline constexpr ::std::size_t bits{521}, bytes{66};
	static inline constexpr ::std::size_t hash_block_size{128};
	using hash = ::fast_io::sha512_context;
	static inline constexpr auto prime{nat_hex<bits>(u8"01ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
		u8"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
		u8"ffff")};
	static inline constexpr auto order{nat_hex<bits>(u8"01ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
		u8"fffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e9138"
		u8"6409")};
	static inline constexpr auto coefficient{nat_hex<bits>(u8"51953eb9618e1c9a1f929a21a0b68540eea2da725b99b315f3b8b489918ef109"
		u8"e156193951ec7e937b1652c0bd3bb1bf073573df883d2c34f1ef451fd46b503f"
		u8"00")};
	static inline constexpr auto gx{nat_hex<bits>(u8"00c6858e06b70404e9cd9e3ecb662395b4429c648139053fb521f828af606b4d"
		u8"3dbaa14b5e77efe75928fe1dc127a2ffa8de3348b3c1856a429bf97e7e31c2e5"
		u8"bd66")};
	static inline constexpr auto gy{nat_hex<bits>(u8"011839296a789a3bc0045c8a5fb42c7d1bd998f54449579b446817afbd17273e"
		u8"662c97ee72995ef42640c550b9013fad0761353c7086a272c24088be94769fd1"
		u8"6650")};

	// Column generators 2^(j * ceil(bits / 4)) G for j = 1, 2 and 3.
	static inline constexpr crypto_uint<bits> comb_x[3]{
		nat_hex<bits>(u8"00c21ccfbf17e32a93cbd0ac2f8d6daf7c23b6f992cc8ceb431338b4cfe4a400"
			u8"5eea889980bf73d92d11512e973ed3e0c2706ca52cc16b7fb4901036eb9b66fd"
			u8"07ca"),
		nat_hex<bits>(u8"003999c13124479115ce7fde007761f54643554a9d1cdb699aeec305e12b71c3"
			u8"c5204a92d9bf09919ef9d0ac68b58a5b7c7f6cdd6bb564fd36f55f56b5a41bc0"
			u8"fa77"),
		nat_hex<bits>(u8"008850730ca1ff01f6a9882e9886e70ce5c4806c7003509ed794a519395fd5ed"
			u8"6b044c892ea6105a5effe0b239d40ce7c62d647089fb989edd8c05a704cc2934"
			u8"ed82")};
	static inline constexpr crypto_uint<bits> comb_y[3]{
		nat_hex<bits>(u8"0014db813b03625350cfe1fda62beccb07fe9f3b73e7d4d98b5d25e6b77f9a12"
			u8"37f4efc1de8b8cf39fbc25d0297697512873e82d7171595a72af7bd9d6f12f50"
			u8"8cca"),
		nat_hex<bits>(u8"01590ff53eb11534ea4d07190a204ab3b12b1945580a305505f9a8489b5c06c4"
			u8"e3cd9ccd7687be378127c7b5adf6744d40111353ccd394b370ac25f890e1c271"
			u8"ac2d"),
		nat_hex<bits>(u8"0017cd02ae3d561553f86bdc8428777b2bceb47f6b9536bb770a16b10da1a67b"
			u8"f59cdd663f53e19b2ed76f488252cb09e525c1ab078cfd454b5090a78a16dbcc"
			u8"5484")};
};

} // namespace details
} // namespace fast_io::secure
