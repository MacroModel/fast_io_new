export namespace fast_io
{
    using ::fast_io::aes_ctx;
    using ::fast_io::aes128;
    using ::fast_io::aes192;
    using ::fast_io::aes256;
    using ::fast_io::chacha20_key;
    using ::fast_io::poly1305_authenticate;
    using ::fast_io::poly1305_verify;
    using ::fast_io::basic_chacha20_poly1305_key;
    using ::fast_io::chacha20_poly1305_key;
    using ::fast_io::xchacha20_poly1305_key;
    namespace transcoders
    {
        using ::fast_io::transcoders::aes_ctr;
    }
    using ::fast_io::rapidhash64;
    using ::fast_io::native_swiss_hasher;
    using ::fast_io::crc32_context;
    using ::fast_io::crc32c_context;
    using ::fast_io::md5_context;
    using ::fast_io::sha1_context;
    using ::fast_io::sha224_context;
    using ::fast_io::sha256_context;
    using ::fast_io::sha384_context;
    using ::fast_io::sha512_context;
    using ::fast_io::sha512_224_context;
    using ::fast_io::sha512_256_context;
    using ::fast_io::basic_blake2b_context;
    using ::fast_io::basic_blake2s_context;
    using ::fast_io::blake2b_context;
    using ::fast_io::blake2s_context;
    using ::fast_io::blake2b_mac_context;
    using ::fast_io::blake2s_mac_context;
    using ::fast_io::basic_blake2bp_context;
    using ::fast_io::basic_blake2sp_context;
    using ::fast_io::blake2bp_context;
    using ::fast_io::blake2sp_context;
    using ::fast_io::blake2bp_mac_context;
    using ::fast_io::blake2sp_mac_context;
    using ::fast_io::blake3_context;
    using ::fast_io::blake3_keyed_context;
    using ::fast_io::blake3_derive_key_context;
    using ::fast_io::sha3_224_context;
    using ::fast_io::sha3_256_context;
    using ::fast_io::sha3_384_context;
    using ::fast_io::sha3_512_context;
    using ::fast_io::shake128_context;
    using ::fast_io::shake256_context;
    namespace manipulators
    {
        using ::fast_io::manipulators::digest_format;
        using ::fast_io::manipulators::hash_digest;
        using ::fast_io::manipulators::hash_digest_upper;
        using ::fast_io::manipulators::hash_digest_raw_bytes;
        using ::fast_io::manipulators::hash_compress;
        using ::fast_io::manipulators::hash_compress_upper;
        using ::fast_io::manipulators::hash_compress_raw_bytes;
        using ::fast_io::manipulators::aes128_gcm_encode;
        using ::fast_io::manipulators::aes128_gcm_decoded_get;
        using ::fast_io::manipulators::blake3_xof;
        using ::fast_io::manipulators::aes_ctr_stream;
    }
    namespace secure
    {
        using ::fast_io::secure::basic_gcm_input;
        using ::fast_io::secure::gcm_input;
    }
    namespace details
    {
        using ::fast_io::details::support_hardware_crc32c;
    }
}
