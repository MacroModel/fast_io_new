"""Cross-decode fresh fast_io and Python cryptography RFC 8188 messages in both directions."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


def context(key, salt):
    """Derive independent keys and a nonce function from the public RFC labels."""
    def derive(label, length):
        return HKDF(hashes.SHA256(), length, salt, b"Content-Encoding: " + label + b"\0").derive(key)
    base = int.from_bytes(derive(b"nonce", 12), "big")
    return AESGCM(derive(b"aes128gcm", 16)), lambda index: (base ^ index).to_bytes(12, "big")


def encode(key, rs, records):
    """Seal caller-specified padded records, including authenticated malformed test cases."""
    salt = os.urandom(16)
    aead, nonce = context(key, salt)
    header = salt + rs.to_bytes(4, "big") + b"\0"
    return header + b"".join(aead.encrypt(nonce(i), p, b"") for i, p in enumerate(records))


def decode(key, message):
    """Verify the complete fast_io wire representation with a separate AEAD implementation."""
    aead, nonce = context(key, message[:16])
    rs = int.from_bytes(message[16:20], "big")
    assert message[20] == 0 and rs >= 18
    result = bytearray()
    for i, pos in enumerate(range(21, len(message), rs)):
        record = aead.decrypt(nonce(i), message[pos:pos + rs], b"").rstrip(b"\0")
        assert record[-1] == (2 if pos + rs >= len(message) else 1)
        result.extend(record[:-1])
    return bytes(result)


def run(directory):
    """Cover short, full, empty and padded final records plus rejected authenticated framing."""
    key = os.urandom(32)
    source, target = directory / "source", directory / "target"

    def invoke(mode, rs, payload, success=True):
        source.write_bytes(payload)
        target.unlink(missing_ok=True)
        process = subprocess.run([sys.argv[1], mode, key.hex(), str(rs), source, target], check=False)
        assert process.returncode == (0 if success else 2), (rs, mode, process.returncode)
        return target.read_bytes()

    for rs in [18, 23, 32, 128, 4096, 16384]:
        capacity = rs - 17
        for n in [0, 1, capacity, capacity + 1, 2 * capacity, 2 * capacity + 1]:
            data = os.urandom(n)
            assert decode(key, invoke("--encode", rs, data)) == data
            pieces = [data[j:j + capacity] for j in range(0, n, capacity)] or [b""]
            framed = [p + b"\1" for p in pieces[:-1]] + [pieces[-1] + b"\2"]
            assert invoke("--decode", rs, encode(key, rs, framed)) == data
    for records in [[b""], [b"\0" * 8], [b"x\3"], [b"x\1"], [b"\2" + b"\0" * 7, b"\2"]]:
        assert invoke("--decode", 24, encode(key, 24, records), False) == b""
    message = encode(key, 24, [b"first!\1\0", b"ok\2"])
    for bad in [message[:16] + b"\xff\xff\xff\xff" + message[20:],
                message[:16] + b"\0\0\0\x11" + message[20:]]:
        assert invoke("--decode", 24, bad, False) == b""
    print("PASS independent bidirectional AESGCM and HKDF, boundary records and authenticated malformed framing")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        run(Path(temp))
