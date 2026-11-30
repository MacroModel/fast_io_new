#pragma once

#include <algorithm>
#include <array>
#include <cerrno>
#include <cstring>
#include <fast_io_utf.h>
#include <memory>
#include <openssl/evp.h>
#include <openssl/pem.h>
#include <openssl/rsa.h>
#include <fast_io_crypto.h>
#include <fast_io_base64.h>
#include <optional>

namespace transform_matrix
{
/** @brief Supplies public, deterministic test vectors for cross-runtime CTR interoperability. */
inline constexpr std::byte test_key[32]{
	std::byte{0}, std::byte{1}, std::byte{2}, std::byte{3}, std::byte{4}, std::byte{5}, std::byte{6}, std::byte{7},
	std::byte{8}, std::byte{9}, std::byte{10}, std::byte{11}, std::byte{12}, std::byte{13}, std::byte{14}, std::byte{15},
	std::byte{16}, std::byte{17}, std::byte{18}, std::byte{19}, std::byte{20}, std::byte{21}, std::byte{22}, std::byte{23},
	std::byte{24}, std::byte{25}, std::byte{26}, std::byte{27}, std::byte{28}, std::byte{29}, std::byte{30}, std::byte{31}};
inline constexpr std::byte test_iv[16]{std::byte{0x45}, std::byte{0x67}, std::byte{0x89}, std::byte{0xab},
	std::byte{0}, std::byte{0}, std::byte{0}, std::byte{0}, std::byte{0}, std::byte{0}, std::byte{0}, std::byte{0},
	std::byte{0xff}, std::byte{0xff}, std::byte{0xff}, std::byte{0xfc}};
inline constexpr char alphabet[]{"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"};

/** @brief Maps the RFC 4648 alphabet to unsigned sextets. A sentinel marks every non-alphabet byte. */
inline constexpr auto base64_digits = [] {
	std::array<unsigned char, 256> result{};
	result.fill(255);
	for (unsigned i{}; i != 64; ++i)
	{
		result[static_cast<unsigned char>(alphabet[i])] = static_cast<unsigned char>(i);
	}
	return result;
}();

/** @brief Owns bounded carry, a native UTF converter, or an EVP RSA context for one message layer. */
struct stage
{
	char kind{};
	bool decode{}, failed{}, padded{};
	std::array<char, 256> carry{};
	std::size_t used{};
	std::optional<fast_io::transcoders::aes_ctr<32>> aes;
	using order = fast_io::encoding_scheme;
	fast_io::transcoders::utf_wire<char8_t,char16_t,order::utf,order::utf_le> encode_text;
	fast_io::transcoders::utf_wire<char16_t,char8_t,order::utf_le,order::utf> decode_text;
	std::unique_ptr<EVP_PKEY_CTX, decltype(&EVP_PKEY_CTX_free)> rsa{nullptr, EVP_PKEY_CTX_free};

	/** @brief Opens only the provider selected for this particular layer. */
	void start(char operation, bool reverse, EVP_PKEY *key)
	{
		kind = operation;
		decode = reverse;
		if (kind == 'A')
		{
			aes.emplace(test_key, test_iv);
		}
		else if (kind == 'R')
		{
			rsa.reset(EVP_PKEY_CTX_new(key, nullptr));
			if (!rsa || (decode ? EVP_PKEY_decrypt_init(rsa.get()) : EVP_PKEY_encrypt_init(rsa.get())) <= 0 ||
				EVP_PKEY_CTX_set_rsa_padding(rsa.get(), RSA_PKCS1_OAEP_PADDING) <= 0 ||
				EVP_PKEY_CTX_set_rsa_oaep_md(rsa.get(), EVP_sha256()) <= 0 ||
				EVP_PKEY_CTX_set_rsa_mgf1_md(rsa.get(), EVP_sha256()) <= 0) { std::abort(); }
		}
		else if (kind != 'B' && kind != 'U') { std::abort(); }
	}

	/** @brief Emits one padded or unpadded Base64 quartet, or decodes one canonical input quartet. */
	void base64(char const *p, std::size_t n, char *&out) noexcept
	{
		auto data{reinterpret_cast<unsigned char const *>(p)};
		if (!decode)
		{
			unsigned word{static_cast<unsigned>(data[0]) << 16};
			if (n > 1) { word |= static_cast<unsigned>(data[1]) << 8; }
			if (n > 2) { word |= data[2]; }
			*out++ = alphabet[word >> 18];
			*out++ = alphabet[(word >> 12) & 63];
			*out++ = n > 1 ? alphabet[(word >> 6) & 63] : '=';
			*out++ = n > 2 ? alphabet[word & 63] : '=';
			return;
		}
		if (n != 4 || padded) { failed = true; return; }
		bool const third{data[2] != '='}, fourth{data[3] != '='};
		unsigned a{base64_digits[data[0]]}, b{base64_digits[data[1]]};
		unsigned c{third ? static_cast<unsigned>(base64_digits[data[2]]) : 0u};
		unsigned d{fourth ? static_cast<unsigned>(base64_digits[data[3]]) : 0u};
		if ((a | b | c | d) >= 64 || (!third && (fourth || (b & 15u))) || (!fourth && (c & 3u)))
		{ failed = true; return; }
		*out++ = static_cast<char>((a << 2) | (b >> 4));
		if (third) { *out++ = static_cast<char>((b << 4) | (c >> 2)); }
		if (fourth) { *out++ = static_cast<char>((c << 6) | d); }
		padded = !fourth;
	}

	/** @brief Processes one RSA-2048 OAEP frame or one Base64 quantum. */
	void unit(char const *p, std::size_t n, char *&out) noexcept
	{
		if (kind == 'B') { base64(p, n, out); return; }
		std::size_t written{256};
		auto dest{reinterpret_cast<unsigned char *>(out)};
		auto src{reinterpret_cast<unsigned char const *>(p)};
		int rc{decode ? EVP_PKEY_decrypt(rsa.get(), dest, &written, src, n) :
						EVP_PKEY_encrypt(rsa.get(), dest, &written, src, n)};
		if (rc <= 0) { failed = true; return; }
		out += written;
	}

	/** @brief Uses the library's checked byte engine, including unaligned UTF-16LE and fragmented scalars. */
	void text(char const *&src, char const *last, char *&out, char *end) noexcept
	{
		auto p{reinterpret_cast<std::byte const *>(src)}, e{reinterpret_cast<std::byte const *>(last)};
		auto q{reinterpret_cast<std::byte *>(out)}, limit{reinterpret_cast<std::byte *>(end)};
		auto result{decode ? decode_text.try_process(p,e,q,limit) : encode_text.try_process(p,e,q,limit)};
		src = reinterpret_cast<char const *>(result.input);
		out = reinterpret_cast<char *>(result.output);
		failed = result.status == fast_io::transcoders::utf_status::invalid;
	}

	/** @brief Converts as much as both ranges permit and keeps the last incomplete wire unit in bounded storage. */
	void process(char const *&src, char const *last, char *&out, char *end) noexcept
	{
		if (kind == 'A')
		{
			auto n{static_cast<std::size_t>(std::min(last - src, end - out))};
			aes->transform(reinterpret_cast<std::byte const *>(src), n, reinterpret_cast<std::byte *>(out));
			src += n;
			out += n;
		}
		else if (kind == 'U') { text(src, last, out, end); }
		else
		{
			auto const width{kind == 'B' ? (decode ? 4u : 3u) : (decode ? 256u : 190u)};
			auto const room{kind == 'B' ? 4 : 256};
			while (src != last && end - out >= room && !failed)
			{
				if (kind == 'B' && !used && !padded)
				{
					auto const incoming{static_cast<std::size_t>(last - src)};
					auto const space{static_cast<std::size_t>(end - out)};
					if (decode)
					{
						auto n{fast_io::transcoders::base64_decode_blocks(src, std::min(incoming/4, space/3),
							reinterpret_cast<unsigned char *>(out))};
						if (n) { src += n*4; out += n*3; continue; }
					}
					else
					{
						auto n{std::min(incoming/3, space/4)};
						if (n)
						{
							fast_io::transcoders::base64_encode_blocks(reinterpret_cast<unsigned char const *>(src), n, out);
							src += n*3; out += n*4; continue;
						}
					}
				}
				if (!used && static_cast<std::size_t>(last - src) >= width)
				{
					unit(src, width, out);
					src += width;
				}
				else
				{
					auto n{std::min<std::size_t>(static_cast<std::size_t>(last - src), width - used)};
					std::memcpy(carry.data() + used, src, n);
					src += n;
					used += n;
					if (used == width) { unit(carry.data(), used, out); used = 0; }
				}
			}
		}
	}

	/** @brief Flushes valid final encryption fragments and records malformed trailing wire data. */
	void finish(char *&out) noexcept
	{
		if (kind == 'U')
		{
			failed = failed || (decode ? decode_text.pending_bytes() : encode_text.pending_bytes()) != 0;
			return;
		}
		if (used && !failed)
		{
			if (decode) { failed = true; }
			else { unit(carry.data(), used, out); }
		}
		used = 0;
	}
};

/** @brief Raises the provider's traditional data error directly at the failing CPO when that ABI is present. */
inline void observe_legacy_error(bool failed)
{
#if defined(__cpp_exceptions)
	if (failed) { ::fast_io::throw_parse_code(::fast_io::parse_code::invalid); }
#else
	// The C providers expose status. A pure HC caller checks this same state at its typed throws boundary.
	(void)failed;
#endif
}

/** @brief A copyable engine reference lets the harness audit each layer after a synchronous or deferred operation. */
struct engine
{
	/** @brief Permits the serial async driver to suspend between bounded steps while this engine retains its state. */
	template <bool Input>
	friend constexpr ::std::true_type async_transcode_step_define(::fast_io::transcode_reserve_t<engine>, ::std::bool_constant<Input>) noexcept
	{
		return {};
	}

	using from_value_type = char;
	using to_value_type = char;
	stage *state;
};

/** @brief Guarantees enough contiguous output for the largest supported atomic transform. */
inline constexpr std::size_t transcode_min_output_size_define(fast_io::transcode_reserve_t<engine>, fast_io::transcode_phase) noexcept
{
	return 256;
}

/** @brief Publishes precise source and destination progress to the public fast_io transcoder. */
inline fast_io::basic_transcode_process_result<char, char>
transcode_process_define(engine &e, char const *p, char const *last, char *out, char *end)
{
	if (!e.state->failed) { e.state->process(p, last, out, end); }
	if (e.state->failed) { observe_legacy_error(true); p = last; }
	return {p, out, p == last ? fast_io::transcode_step_status::need_input : fast_io::transcode_step_status::need_output};
}

/** @brief Publishes any terminal quantum before closing this specific layer. */
inline fast_io::basic_transcode_drain_result<char> transcode_finish_define(engine &e, char *out, char *end)
{
	if (end - out < 256) { return {out, fast_io::transcode_drain_status::need_output}; }
	e.state->finish(out);
	observe_legacy_error(e.state->failed);
	return {out, fast_io::transcode_drain_status::complete};
}
} // namespace transform_matrix
