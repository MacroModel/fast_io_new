#!/usr/bin/env python3
"""Generate reproducible binary80 and binary128 decimal inputs and exact bit oracles."""

import argparse
from collections import Counter
import csv
import hashlib
from itertools import product
from pathlib import Path
import random
import struct
import sys


TARGETS = {80: 64, 128: 113}
COUNTS = {"ordinary": 4096, "limb-boundary": 4096, "long-tail": 4096, "scientific": 2048,
          "digit-exhaustion": 96, "two-limb-divisor": 2048}
FIXTURES = tuple((bits, shape) for bits, shape in product(TARGETS, COUNTS)
                 if bits == 80 or shape != "two-limb-divisor")


def sample_digits(rng, count):
    return rng.choice("123456789") + "".join(rng.choices("0123456789", k=count - 1))


def sample_fixed(rng, left, right):
    return (sample_digits(rng, left) + "." + "".join(rng.choices("0123456789", k=right - 1))
            + rng.choice("12346789"))


def tokens(bits, shape):
    rng = random.Random(501844 + list(COUNTS).index(shape))
    precision = TARGETS[bits]
    rows = []
    for index in range(COUNTS[shape]):
        if shape == "ordinary":
            body = sample_fixed(rng, rng.randint(1, 6), rng.randint(1, 6))
        elif shape == "limb-boundary":
            center = 27 if bits == 80 else 6
            body = sample_fixed(rng, rng.randint(1, 4), center - 2 + index % 6)
        elif shape == "long-tail":
            body = sample_fixed(rng, rng.randint(1, 12), rng.randint(40, 128))
        elif shape == "scientific":
            width = rng.randint(5, 18)
            body = sample_fixed(rng, 1, width)
            if index % 4 == 0:
                exponent = width - rng.randint(1, 6)
            elif index % 4 == 1:
                exponent = rng.randint(40, 500)
            elif index % 4 == 2:
                exponent = -rng.randint(7, 99)
            else:
                exponent = rng.choice((-1, 1)) * rng.randint(800, 4200)
            body += f"{rng.choice(('e', 'E'))}{exponent:+d}"
        elif shape == "two-limb-divisor":
            # This interval requires a 65-bit divisor and a 128-bit dividend at binary80 precision.
            digits = str(rng.randrange(5 << 125, 1 << 128))
            body = digits[:-1] + "." + rng.choice("12346789")
        else:
            width = (11992, 11999, 12000, 12001, 12008, 12016)[index % 6]
            if index < 72:
                # Both tie parities and either adjacent decimal at the final significant digit.
                pair = (index // 18) * 2 + (index % 2)
                midpoint = ((1 << precision) + 2 * pair + 1) * 5**precision
                offset = (-1, 0, 1)[(index // 6) % 3]
                digits = str(midpoint * 10**(width - precision - 1) + offset)
                body = digits[0] + "." + digits[1:]
            else:
                body = sample_fixed(rng, 1, width - 1)
        rows.append(rng.choice(("", "-")) + body)
    rng.shuffle(rows)
    return rows


def coefficient(token):
    mantissa, _, exponent = token.lower().partition("e")
    whole, _, frac = mantissa.lstrip("-").partition(".")
    digits = (whole + frac).lstrip("0")
    return token.startswith("-"), digits, int(exponent or 0) - len(frac)


def exact_fields(token, bits):
    """Round an exact rational to the target's normal encoding using integer division."""
    negative, digits, decade = coefficient(token)
    numerator = int(digits)
    if decade >= 0:
        numerator *= 10**decade
        denominator = 1
    else:
        denominator = 10**-decade
    exponent = numerator.bit_length() - denominator.bit_length()
    if (numerator < (denominator << exponent) if exponent >= 0
            else (numerator << -exponent) < denominator):
        exponent -= 1
    precision = TARGETS[bits]
    shift = precision - 1 - exponent
    if shift >= 0:
        numerator <<= shift
    else:
        denominator <<= -shift
    significand, residue = divmod(numerator, denominator)
    twice = 2 * residue
    significand += twice > denominator or (twice == denominator and significand % 2 != 0)
    if significand == 1 << precision:
        significand >>= 1
        exponent += 1
    assert -16382 <= exponent <= 16383 and 1 << (precision - 1) <= significand < 1 << precision
    sign_and_exponent = (negative << 15) | (16383 + exponent)
    if bits == 80:
        return struct.pack("<QQ", significand, sign_and_exponent)
    fraction = significand - (1 << 112)
    return ((sign_and_exponent << 112) | fraction).to_bytes(16, "little")


def intended_division(token, bits):
    """Model the scaled operand widths from the parser's exact coefficient and exponent."""
    _, digits, decade = coefficient(token)
    decade += max(len(digits) - 12000, 0)
    if decade >= 0:
        return "power_of_two"
    numerator = int(digits[:12000])
    denominator = 5**-decade
    ratio_exponent = numerator.bit_length() - denominator.bit_length()
    if (numerator < (denominator << ratio_exponent) if ratio_exponent >= 0
            else (numerator << -ratio_exponent) < denominator):
        ratio_exponent -= 1
    shift = TARGETS[bits] - 1 - ratio_exponent
    dividend_bits = numerator.bit_length() + max(0, shift)
    divisor_bits = denominator.bit_length() + max(0, -shift)
    if max(dividend_bits, divisor_bits) > 128:
        return "at_least_three_limbs"
    return "division_128_by_64" if divisor_bits <= 64 else "division_128_by_128"


def fixture_name(bits, shape, suffix):
    return f"fp{bits}-{shape}.{suffix}"


def fnv(data):
    digest = 14695981039346656037
    for byte in data:
        digest = ((digest ^ byte) * 1099511628211) & ((1 << 64) - 1)
    return digest


def generate(destination):
    if hasattr(sys, "set_int_max_str_digits"):
        sys.set_int_max_str_digits(0)
    destination.mkdir(parents=True, exist_ok=True)
    with (destination / "manifest.csv").open("w", newline="") as stream:
        columns = ("bits", "shape", "records", "minimum_token_bytes", "maximum_token_bytes", "bytes",
                   "text_sha256", "oracle_sha256", "text_fnv", "oracle_fnv", "power_of_two",
                   "division_128_by_64", "division_128_by_128", "at_least_three_limbs")
        writer = csv.writer(stream)
        writer.writerow(columns)
        for bits, shape in FIXTURES:
            corpus = tokens(bits, shape)
            text = ("\n".join(corpus) + "\n@").encode("ascii")
            oracle = b"".join(exact_fields(token, bits) for token in corpus)
            categories = Counter(intended_division(token, bits) for token in corpus)
            (destination / fixture_name(bits, shape, "txt")).write_bytes(text)
            (destination / fixture_name(bits, shape, "bin")).write_bytes(oracle)
            writer.writerow((bits, shape, len(corpus), min(map(len, corpus)), max(map(len, corpus)), len(text),
                             hashlib.sha256(text).hexdigest(), hashlib.sha256(oracle).hexdigest(),
                             fnv(text), fnv(oracle), *(categories[key] for key in columns[10:])))
    print(f"Generated {len(FIXTURES)} external fixtures and exact bit oracles", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output_dir", type=Path, help="directory for the fixtures, oracles, and manifest")
    generate(parser.parse_args().output_dir)


if __name__ == "__main__":
    main()
