#!/usr/bin/env python3
"""Drive C++ static_cast pairs and check them against exact rational arithmetic."""

import argparse
from collections import Counter
import csv
from dataclasses import dataclass
from decimal import Context, Decimal, ROUND_HALF_EVEN
from fractions import Fraction
from functools import cache
from pathlib import Path
import random
import resource
import signal
import subprocess
import sys

sys.set_int_max_str_digits(0)
resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


@dataclass(frozen=True)
class Format:
    kind: str
    precision: int
    exponent: int
    software: bool
    name: str

    @property
    def decimal(self):
        return self.kind in "DP"

    @property
    def integer(self):
        return self.kind in "IUQ"

    @property
    def bits(self):
        if self.kind == "M":
            return 128
        if self.kind == "X":
            return 80
        if self.decimal:
            return self.exponent
        if self.integer:
            return self.precision
        return self.precision + self.exponent + 1

    @property
    def bias(self):
        if self.decimal:
            return {32: 101, 64: 398, 128: 6176}[self.bits]
        return (1 << (self.exponent - 1)) - 1

    @property
    def minimum(self):
        return -self.bias if self.decimal else 1 - self.bias

    @property
    def maximum(self):
        if self.decimal:
            return {32: 90, 64: 369, 128: 6111}[self.bits]
        return self.bias + (self.kind == "F")

    @property
    def payload_width(self):
        if self.kind == "M":
            return 51
        return self.precision - 1

    @property
    def significand_field(self):
        return self.precision + (self.kind == "X")

    @property
    def signed_bounds(self):
        if self.kind == "Q":
            return 0, 1
        upper = 1 << (self.bits - (self.kind == "I"))
        return (-upper if self.kind == "I" else 0), upper - 1


@dataclass(frozen=True)
class Value:
    sign: bool = False
    magnitude: Fraction = Fraction(0)
    category: str = "finite"
    payload: int = 0
    quantum: int = 0

    @property
    def number(self):
        return -self.magnitude if self.sign else self.magnitude


@cache
def power(base, exponent):
    return Fraction(base ** exponent) if exponent >= 0 else Fraction(1, base ** -exponent)


def finite(number, sign=False, quantum=0):
    return Value(sign if not number else number < 0, abs(Fraction(number)), quantum=quantum)


def fraction_coefficient(value):
    """Return the exact decimal coefficient and its quantum for a dyadic."""
    numerator, denominator = value.as_integer_ratio()
    unit = denominator.bit_length() - 1
    assert denominator == 1 << unit
    coefficient = numerator * 5 ** unit
    while coefficient and coefficient % 10 == 0 and unit > 0:
        coefficient //= 10
        unit -= 1
    return coefficient, -unit


# The compressed bit layouts in Mike Cowlishaw's Densely Packed Decimal paper
# are expressed here as position names. Digit quartets are abcd, efgh and ijkm.
# https://www.speleotrove.com/decimal/DPDecimal.html
DPD_LAYOUTS = {
    "000": "bcdfgh0jkm",
    "001": "bcdfgh100m",
    "010": "bcdjkh101m",
    "100": "jkdfgh110m",
    "110": "jkd00h111m",
    "101": "fgd01h111m",
    "011": "bcd10h111m",
    "111": "00d11h111m",
}


def encode_declet(number):
    bits = f"{number // 100:04b}{number // 10 % 10:04b}{number % 10:04b}"
    positions = dict(zip("abcdefghijkm", bits))
    positions.update({"0": "0", "1": "1"})
    selection = "".join(positions[marker] for marker in "aei")
    return int("".join(positions[marker] for marker in DPD_LAYOUTS[selection]), 2)


ENCODE_DECLET = tuple(map(encode_declet, range(1000)))
DECODE_DECLET = {bits: number for number, bits in enumerate(ENCODE_DECLET)}
for number, bits in enumerate(ENCODE_DECLET):
    if number // 100 >= 8 and number // 10 % 10 >= 8 and number % 10 >= 8:
        DECODE_DECLET.update({bits | (alias << 8): number for alias in (1, 2, 3)})
assert len(DECODE_DECLET) == 1024
assert tuple(ENCODE_DECLET[i] for i in (5, 9, 55, 99, 555, 999)) == (5, 9, 85, 95, 725, 255)


def encode_decimal(fmt, sign, coefficient=0, quantum=0, category="finite"):
    width, precision = fmt.bits, fmt.precision
    trailing_bits = (precision - 1) // 3 * 10
    continuation = width - 6 - trailing_bits
    sign_bit = int(sign) << (width - 1)
    biased = fmt.bias + quantum
    if category == "infinity":
        return sign_bit | (30 << (width - 6))
    if category in ("nan", "snan"):
        special = (31 << (width - 6)) | ((category == "snan") << (width - 7))
        if fmt.kind == "D":
            return sign_bit | special | coefficient
        combination = special
    elif fmt.kind == "D":
        coefficient_width = width - continuation - 3
        if coefficient < 1 << coefficient_width:
            return sign_bit | (biased << coefficient_width) | coefficient
        stored = coefficient_width - 2
        return sign_bit | (3 << (width - 3)) | (biased << stored) | (coefficient % (1 << stored))
    else:
        leading, coefficient = divmod(coefficient, 10 ** (precision - 1))
        top, bottom = divmod(biased, 1 << continuation)
        combination = (top * 8 + leading if leading < 8 else 24 + top * 2 + leading % 2)
        combination = (combination << (width - 6)) | (bottom << trailing_bits)
    result = sign_bit | combination
    for shift in range(0, trailing_bits, 10):
        coefficient, declet = divmod(coefficient, 1000)
        result |= ENCODE_DECLET[declet] << shift
    return result


def decode_decimal(fmt, raw):
    width, precision = fmt.bits, fmt.precision
    trailing_bits = (precision - 1) // 3 * 10
    continuation = width - 6 - trailing_bits
    sign = bool(raw >> (width - 1))
    combined = (raw >> (width - 6)) & 31
    if combined == 30:
        return Value(sign, category="infinity")
    category = "finite"
    if combined == 31:
        category = "snan" if (raw >> (width - 7)) & 1 else "nan"
    if fmt.kind == "D":
        if combined == 31:
            coefficient = raw % (1 << trailing_bits)
            return Value(sign, category=category, payload=coefficient if coefficient < 10 ** (precision - 1) else 0)
        stored = width - continuation - 3
        steered = combined >= 24
        if steered:
            stored -= 2
        biased = (raw >> stored) & ((1 << (continuation + 2)) - 1)
        coefficient = (raw % (1 << stored)) + ((1 << (stored + 2)) if steered else 0)
        if coefficient >= 10 ** precision:
            coefficient = 0
    else:
        leading = combined % 8 if combined < 24 else 8 + combined % 2
        top = combined // 8 if combined < 24 else (combined - 24) // 2
        biased = (top << continuation) | ((raw >> trailing_bits) % (1 << continuation))
        coefficient = leading if combined != 31 else 0
        for position in reversed(range(0, trailing_bits, 10)):
            coefficient = coefficient * 1000 + DECODE_DECLET[(raw >> position) & 1023]
        if combined == 31:
            return Value(sign, category=category, payload=coefficient)
    quantum = biased - fmt.bias
    return Value(sign, coefficient * power(10, quantum), quantum=quantum)


BINARY64 = Format("B", 52, 11, False, "binary64 component")


def encode_binary_fields(fmt, sign, exponent, fraction):
    field = fmt.significand_field
    integer_bit = (1 << fmt.precision) if fmt.kind == "X" and exponent else 0
    return (((int(sign) << fmt.exponent) | exponent) << field) | integer_bit | fraction


def encode_special(fmt, sign, category, payload=0):
    if fmt.decimal:
        return encode_decimal(fmt, sign, payload, category=category)
    if fmt.kind == "M":
        return encode_special(BINARY64, sign, category, payload) << 64
    top = (1 << fmt.exponent) - 1
    if fmt.kind == "F":
        return encode_binary_fields(fmt, sign, top, 7)
    fraction = payload
    if category == "nan":
        fraction |= 1 << fmt.payload_width
    return encode_binary_fields(fmt, sign, top, fraction)


@cache
def decode(fmt, raw):
    if fmt.decimal:
        return decode_decimal(fmt, raw)
    if fmt.integer:
        if fmt.kind == "I" and raw >> (fmt.bits - 1):
            raw -= 1 << fmt.bits
        return finite(raw)
    if fmt.kind == "M":
        high, low = decode(BINARY64, raw >> 64), decode(BINARY64, raw % (1 << 64))
        if high.category != "finite":
            return high
        return finite(high.number + low.number, high.sign)
    sign = bool(raw >> (fmt.bits - 1))
    exponent = (raw >> fmt.significand_field) % (1 << fmt.exponent)
    fraction = raw % (1 << fmt.precision)
    if exponent == (1 << fmt.exponent) - 1:
        if fmt.kind == "F":
            if fraction == 7:
                return Value(sign, category="nan", payload=3)
        elif not fraction:
            return Value(sign, category="infinity")
        else:
            quiet, payload = divmod(fraction, 1 << fmt.payload_width)
            return Value(sign, category="nan" if quiet else "snan", payload=payload)
    coefficient = fraction + ((1 << fmt.precision) if exponent else 0)
    return Value(sign, coefficient * power(2, max(1, exponent) - fmt.bias - fmt.precision))


def floor_binary_log(value):
    numerator, denominator = value.as_integer_ratio()
    estimate = numerator.bit_length() - denominator.bit_length()
    return estimate - (value < power(2, estimate))


def round_binary(fmt, value):
    if not value.magnitude:
        return encode_binary_fields(fmt, value.sign, 0, 0)
    exponent = floor_binary_log(value.magnitude)
    if exponent > fmt.maximum:
        return encode_special(fmt, value.sign, "infinity")
    quantum = max(exponent, fmt.minimum) - fmt.precision
    coefficient = round(value.magnitude / power(2, quantum))
    if coefficient >= 1 << (fmt.precision + 1):
        coefficient >>= 1
        exponent += 1
    if exponent > fmt.maximum:
        return encode_special(fmt, value.sign, "infinity")
    if fmt.kind == "F" and exponent == fmt.maximum and coefficient >= 15:
        return encode_special(fmt, value.sign, "nan")
    field = max(1, exponent + fmt.bias) if coefficient >= 1 << fmt.precision else 0
    return encode_binary_fields(fmt, value.sign, field, coefficient % (1 << fmt.precision))


IBM_MAX = decode(BINARY64, 0x7FEFFFFFFFFFFFFF).magnitude + decode(BINARY64, 0x7C8FFFFFFFFFFFFE).magnitude


def round_ibm(value):
    high = round_binary(BINARY64, value)
    high_value = decode(BINARY64, high)
    if high_value.category != "finite":
        return high << 64
    if value.magnitude and floor_binary_log(value.magnitude) < -968:
        # With the top near binary64 underflow, both components share its
        # subnormal quantum. Round to that grid before splitting the residual.
        rounded_value = round(value.number / power(2, -1074)) * power(2, -1074)
        high = round_binary(BINARY64, finite(rounded_value, value.sign))
        high_value = decode(BINARY64, high)
        residual = rounded_value - high_value.number
    else:
        residual = value.number - high_value.number
    low = round_binary(BINARY64, finite(residual))
    rounded = high_value.number + decode(BINARY64, low).number
    if abs(rounded) > IBM_MAX:
        return encode_special(BINARY64, value.sign, "infinity") << 64
    return (high << 64) | low


def round_decimal(source_fmt, destination, value):
    if source_fmt.decimal:
        coefficient = int(value.magnitude / power(10, value.quantum))
        quantum = value.quantum
    else:
        coefficient, quantum = fraction_coefficient(value.magnitude)
    context = Context(prec=destination.precision,
                      Emin=destination.minimum + destination.precision - 1,
                      Emax=destination.maximum + destination.precision - 1,
                      rounding=ROUND_HALF_EVEN, clamp=1, traps=[])
    decimal = Decimal((int(value.sign), tuple(map(int, str(coefficient))), quantum))
    rounded = context.create_decimal(decimal)
    if rounded.is_infinite():
        return encode_special(destination, value.sign, "infinity")
    _, digits, exponent = rounded.as_tuple()
    coefficient = int("".join(map(str, digits)))
    return encode_decimal(destination, value.sign, coefficient, exponent)


def payload_for(source, destination, value):
    payload = value.payload
    if source.decimal and destination.decimal:
        shift = destination.payload_width - source.payload_width
        return payload * 10 ** shift if shift >= 0 else payload // 10 ** -shift
    if destination.decimal:
        return payload % 10 ** destination.payload_width
    if not source.decimal:
        shift = destination.payload_width - source.payload_width
        return payload << shift if shift >= 0 else payload >> -shift
    return payload % (1 << destination.payload_width)


def expected(source, destination, raw):
    if source == destination:
        return raw
    value = decode(source, raw)
    if destination.kind == "Q":
        return int(value.category != "finite" or value.magnitude != 0)
    if destination.integer:
        if value.category != "finite":
            return None
        low, high = destination.signed_bounds
        integer = int(value.number)
        if not low <= integer <= high:
            return None
        return integer % (1 << destination.bits)
    if value.category != "finite":
        category = "infinity" if value.category == "infinity" else "nan"
        return encode_special(destination, value.sign, category, payload_for(source, destination, value))
    if destination.decimal:
        return round_decimal(source, destination, value)
    if destination.kind == "M":
        return round_ibm(value)
    return round_binary(destination, value)


def encode_source(fmt, target):
    if fmt.integer:
        lower, upper = fmt.signed_bounds
        return min(max(round(target), lower), upper) % (1 << fmt.bits)
    if fmt.decimal:
        # Decimal is only used to make source encodings here. A high-precision
        # division retains the full dyadic midpoints, including far exponents.
        ctx = Context(prec=20000)
        value = ctx.divide(Decimal(target.numerator), Decimal(target.denominator))
        if not value:
            return encode_decimal(fmt, False)
        _, digits, exponent = value.normalize(ctx).as_tuple()
        reduced = Value(target < 0, abs(target), quantum=exponent)
        # Keep decimal source quantum from the exact normalized input.
        if abs(target) / power(10, exponent) > 10 ** fmt.precision or not fmt.minimum <= exponent <= fmt.maximum:
            bounded = Context(prec=fmt.precision, Emin=fmt.minimum + fmt.precision - 1,
                              Emax=fmt.maximum + fmt.precision - 1, clamp=1, traps=[])
            encoded = bounded.create_decimal(value)
            if encoded.is_infinite():
                return encode_special(fmt, target < 0, "infinity")
            _, digits, exponent = encoded.as_tuple()
        return encode_decimal(fmt, reduced.sign, int("".join(map(str, digits))), exponent)
    if fmt.kind == "M":
        return round_ibm(finite(target))
    return round_binary(fmt, finite(target))


def adjacent(fmt, raw, direction):
    value = decode(fmt, raw)
    if fmt.integer:
        bound = fmt.signed_bounds[direction > 0]
        integer = int(value.number) + direction
        return integer % (1 << fmt.bits) if (integer <= bound if direction > 0 else bound <= integer) else raw
    if value.category != "finite" or value.sign:
        return raw
    if fmt.decimal:
        coefficient = int(value.magnitude / power(10, value.quantum))
        quantum = value.quantum
        while coefficient < 10 ** (fmt.precision - 1) and quantum > fmt.minimum and coefficient:
            coefficient *= 10
            quantum -= 1
        if not coefficient:
            quantum = fmt.minimum
        if direction < 0 and coefficient == 10 ** (fmt.precision - 1) and quantum > fmt.minimum:
            coefficient *= 10
            quantum -= 1
        coefficient += direction
        if coefficient < 0:
            return raw
        if 10 ** fmt.precision <= coefficient:
            coefficient //= 10
            quantum += 1
        return encode_decimal(fmt, False, coefficient, quantum) if quantum <= fmt.maximum else encode_special(fmt, False, "infinity")
    if fmt.kind == "M":
        if not value.magnitude:
            return 1 << 64 if direction > 0 else raw
        exponent = max(-1074, floor_binary_log(value.magnitude) - 105)
        return round_ibm(finite(value.magnitude + direction * power(2, exponent)))
    if not raw and direction < 0:
        return raw
    if fmt.kind == "X":
        exponent, coefficient = divmod(raw, 1 << 64)
        coefficient += direction
        if coefficient == 1 << 64:
            exponent += 1
            coefficient = 1 << 63
        elif coefficient == (1 << 63) - 1 and exponent:
            exponent -= 1
            if exponent:
                coefficient = (1 << 64) - 1
        return (exponent << 64) | coefficient
    return raw + direction


@cache
def source_cases(fmt):
    rng = random.Random(712400 + fmt.bits * 23 + ord(fmt.kind) * 593)
    cases = {}

    def add(raw, label):
        cases.setdefault(raw, label)

    if fmt.software and fmt.bits == 8:
        for raw in range(256):
            add(raw, "exhaustive")
        return cases
    if fmt.integer:
        low, high = fmt.signed_bounds
        for integer in (0, 1, 2, 42, 127, 255, 465, 65520, low, low + 1, high - 1, high, -1, -42):
            if low <= integer <= high:
                add(integer % (1 << fmt.bits), "integer_limits")
        for _ in range(24):
            add(rng.randint(low, high) % (1 << fmt.bits), "random")
        return cases
    if fmt.decimal:
        for sign in (False, True):
            for quantum in (fmt.minimum, -2, 0, fmt.maximum):
                for coefficient in (0, 1, 2, 10 ** (fmt.precision - 1) - 1, 10 ** (fmt.precision - 1), 10 ** fmt.precision - 1):
                    add(encode_decimal(fmt, sign, coefficient, quantum), "decimal_limits")
            for payload in (0, 1, 7, 10 ** (fmt.precision - 2), 10 ** (fmt.precision - 1) - 1):
                add(encode_special(fmt, sign, "nan", payload), "quiet_nan")
                if payload:
                    add(encode_special(fmt, sign, "snan", payload), "signaling_nan")
            add(encode_special(fmt, sign, "infinity"), "infinity")
        if fmt.kind == "P":
            canonical = encode_decimal(fmt, True, 999)
            for alias in (1, 2, 3):
                add(canonical | alias << 8, "noncanonical")
        else:
            bits = fmt.bits
            add(((0x6 << (bits - 4)) | ((1 << (bits - (bits - 6 - (fmt.precision - 1) // 3 * 10) - 5)) - 1)), "noncanonical")
        for _ in range(24):
            exponent = rng.randint(fmt.minimum, fmt.maximum)
            add(encode_decimal(fmt, bool(rng.getrandbits(1)), rng.randrange(10 ** fmt.precision), exponent), "random")
        return cases
    if fmt.kind == "M":
        for sign in (False, True):
            sign_bits = (1 << 63) if sign else 0
            for high, low in (
                (0, 0), (1, 0), (0x000FFFFFFFFFFFFF, 0), (0x0010000000000000, 0),
                (0x3FF0000000000000, 0x3C90000000000000),
                (0x3FF0000000000000, 0x3370000000000000),
                (0x3FF0000000000000, 0xB370000000000000),
                (0x3FF0000000000000, 1), (0x7FEFFFFFFFFFFFFF, 0x7C8FFFFFFFFFFFFE),
            ):
                add(((high ^ sign_bits) << 64) | (low ^ (sign_bits if low else 0)),
                    "sparse_components" if low else "binary_limits")
            for payload in (0, 1, 7, 1 << 50, (1 << 51) - 1):
                add(encode_special(fmt, sign, "nan", payload), "quiet_nan")
                if payload:
                    add(encode_special(fmt, sign, "snan", payload), "signaling_nan")
            add(encode_special(fmt, sign, "infinity"), "infinity")
        return cases
    maximum_exponent = (1 << fmt.exponent) - 2
    mask = (1 << fmt.precision) - 1
    for sign in (False, True):
        for exponent in (0, 1, fmt.bias - 1, fmt.bias, maximum_exponent):
            for coefficient in (0, 1, 2, mask - 1, mask):
                add(encode_binary_fields(fmt, sign, exponent, coefficient), "binary_limits")
        for payload in (0, 1, 1 << (fmt.payload_width - 1), (1 << fmt.payload_width) - 1):
            add(encode_special(fmt, sign, "nan", payload), "quiet_nan")
            if payload:
                add(encode_special(fmt, sign, "snan", payload), "signaling_nan")
        add(encode_special(fmt, sign, "infinity"), "infinity")
    for _ in range(24):
        exponent = rng.randint(0, maximum_exponent)
        add(encode_binary_fields(fmt, bool(rng.getrandbits(1)), exponent, rng.getrandbits(fmt.precision)), "random")
    return cases


@cache
def boundary_cases(source, destination):
    cases = {}
    if destination.kind in "IU":
        low, high = destination.signed_bounds
        intervals = {"integer_truncation": [low - Fraction(1, 2), low - 1, low, low + Fraction(1, 2),
                                            high, high + Fraction(1, 2), high + 1, Fraction(1, 2)]}
    elif destination.kind == "Q":
        intervals = {"bool_exact": [Fraction(0), Fraction(1), Fraction(1, 2)]}
    elif destination.decimal:
        p = destination.precision
        subnormal = power(10, destination.minimum)
        lowest_normal = subnormal * 10 ** (p - 1)
        quantum_at_one = power(10, 1 - p)
        largest = (10 ** p - 1) * power(10, destination.maximum)
        intervals = {
            "underflow_boundary": [subnormal / 2, subnormal],
            "subnormal_boundary": [lowest_normal - subnormal / 2, lowest_normal],
            "rounding_midpoint": [1 + quantum_at_one / 2, 1 + 3 * quantum_at_one / 2],
            "overflow_boundary": [largest, largest + power(10, destination.maximum) / 2],
        }
    else:
        fmt = BINARY64 if destination.kind == "M" else destination
        base = power(2, fmt.minimum - fmt.precision)
        one_step = power(2, -fmt.precision)
        largest = ((1 << (fmt.precision + 1)) - (2 if fmt.kind == "F" else 1)) * power(2, fmt.maximum - fmt.precision)
        intervals = {
            "underflow_boundary": [base / 2, base],
            "subnormal_boundary": [power(2, fmt.minimum) - base / 2, power(2, fmt.minimum)],
            "rounding_midpoint": [1 + one_step / 2, 1 + 3 * one_step / 2],
            "overflow_boundary": [largest, largest + power(2, fmt.maximum - fmt.precision) / 2],
        }
        if destination.kind == "M":
            intervals["sparse_components"] = [1 + power(2, -1074), 1 - power(2, -200), 1 + power(2, -200), IBM_MAX]
    # Uniform exact values exercise signed zero and commonly shared quantum.
    intervals["exact"] = [Fraction(0), Fraction(1), Fraction(5, 4), Fraction(3, 2), Fraction(42)]
    for label, values in intervals.items():
        for target in values:
            raw = encode_source(source, Fraction(target))
            for candidate in (raw, adjacent(source, raw, -1), adjacent(source, raw, 1)):
                value = decode(source, candidate)
                if value.category == "finite":
                    relation = "at" if value.number == target else ("below" if value.number < target else "above")
                else:
                    relation = "above"
                cases.setdefault(candidate, label + "_" + relation)
                if not source.integer:
                    sign = 127 if source.kind == "M" else source.bits - 1
                    signed = candidate | (1 << sign)
                    if source.kind == "M" and candidate % (1 << 64):
                        signed = candidate ^ (1 << sign) ^ (1 << 63)
                    cases.setdefault(signed, label + "_" + relation)
    return cases


def command_inventory(command):
    command = [*command, "inventory"]
    outputs = subprocess.run(command, check=True, capture_output=True, text=True).stdout
    formats, pairs = {}, {}
    for line in outputs.splitlines():
        if line.startswith("T "):
            _, index, kind, precision, exponent, software, name = line.split(" ", 6)
            formats[int(index)] = Format(kind, int(precision), int(exponent), bool(int(software)), name)
        else:
            _, source, destination, supported, linked = line.split()
            pairs[int(source), int(destination)] = bool(int(supported)), bool(int(linked))
    assert len(formats) >= 13 and sum(fmt.software for fmt in formats.values()) == 13
    assert len(pairs) == len(formats) ** 2
    return formats, pairs


def case_line(source, destination, bits):
    return f"{source} {destination} {bits & ((1 << 64) - 1):016x} {bits >> 64:016x}\n"


def check_bfloat_decimal(command, output, pair, encoding, software):
    binary = Format("B", 7, 8, software, "software bfloat16" if software else "native bfloat16")
    width = (32, 64, 128)[pair % 3]
    decimal = Format(encoding, {32: 7, 64: 16, 128: 34}[width], width, False, f"native decimal{width}")
    source, destination = (decimal, binary) if pair < 3 else (binary, decimal)
    if pair < 3:
        cases = dict(source_cases(decimal))
        cases.update(boundary_cases(decimal, binary))
        minimum = power(2, binary.minimum - binary.precision)
        maximum = ((1 << (binary.precision + 1)) - 1) * power(2, binary.maximum - binary.precision)
        for low in range(0x7f80):
            low_value = decode(binary, low).magnitude
            high_value = decode(binary, low + 1).magnitude if low < 0x7f7f else maximum + power(2, binary.maximum - binary.precision)
            midpoint = (low_value + high_value) / 2
            assert minimum / 2 <= midpoint
            center = encode_source(decimal, midpoint)
            for raw in (adjacent(decimal, center, -1), center, adjacent(decimal, center, 1)):
                cases.setdefault(raw, "adjacent_to_binary_midpoint")
                cases.setdefault(raw | (1 << (width - 1)), "adjacent_to_binary_midpoint")
    else:
        cases = dict.fromkeys(range(1 << 16), "all_binary_encodings")

    inputs = "".join(f"{raw & ((1 << 64) - 1):016x} {raw >> 64:016x}\n" for raw in cases)
    run = subprocess.run(command, input=inputs, text=True, capture_output=True, timeout=240)
    outputs = run.stdout.splitlines()
    counts = Counter()
    with output.with_suffix(".errors").open("w") as errors:
        for raw, line in zip(cases, outputs, strict=False):
            low, high = (int(word, 16) for word in line.split())
            bits = low | (high << 64)
            value = decode(source, raw)
            reference = expected(source, destination, raw)
            wanted, got = decode(destination, reference), decode(destination, bits)
            accepted = (wanted.category, wanted.sign, wanted.magnitude) == (got.category, got.sign, got.magnitude)
            counts["checked"] += 1
            if value.category in ("nan", "snan"):
                counts[value.category] += 1
                # NaN diagnostics and decimal cohorts are implementation choices for the compiler.
                counts["native_payload_differs"] += wanted.payload != got.payload
            elif value.category == "finite":
                counts["finite"] += 1
                if destination.decimal:
                    counts["native_cohort_differs"] += accepted and wanted.quantum != got.quantum
            else:
                counts["infinity"] += 1
            if (bits != reference if software else not accepted):
                counts["mismatch"] += 1
                errors.write(f"{cases[raw]} input={raw:x} reference={reference:x} actual={bits:x}\n")
    with output.with_suffix(".csv").open("w", newline="") as report:
        writer = csv.writer(report)
        columns = ("checked", "finite", "infinity", "nan", "snan", "mismatch",
                   "native_payload_differs", "native_cohort_differs")
        writer.writerow(["source", "destination", "planned", "exit", *columns])
        writer.writerow([source.name, destination.name, len(cases), run.returncode, *(counts[key] for key in columns)])
    print(f"{source.name} -> {destination.name}: {counts['checked']}/{len(cases)}, "
          f"{counts['mismatch']} numeric mismatches, {counts['native_payload_differs']} diagnostic differences, "
          f"{counts['native_cohort_differs']} quantum differences", flush=True)
    return run.returncode == counts["mismatch"] == 0 and len(outputs) == len(cases)


def invalid_samples(fmt, raws):
    selected = {}
    for raw in raws:
        value = decode(fmt, raw)
        label = ("finite_negative" if value.sign else "finite_positive") if value.category == "finite" else value.category
        selected.setdefault(label, raw)
    return selected


def check_matrix(command, output, profile):
    formats, pairs = command_inventory(command)
    stats = {(a, b): Counter() for a, b in pairs}
    results = {(a, b): Counter() for a, b in pairs}

    def is_library(a, b):
        return formats[a].software or formats[b].software

    def inspect(a, b, raw, label, prediction, observed):
        counts = results[a, b]
        counts["checked"] += 1
        low, high = (int(word, 16) for word in observed.split())
        obtained = (high << 64) | low
        destination = formats[b]
        if label == "native_exact":
            good = decode(destination, obtained).number == decode(destination, prediction).number
        else:
            good = obtained == prediction
            if not good and destination.kind == "M":
                # Equivalent zero residuals or a different exact split may
                # represent the same rounded IBM value.
                wanted = decode(destination, prediction)
                got = decode(destination, obtained)
                good = (got.sign, got.category, got.magnitude, got.payload) == (
                    wanted.sign, wanted.category, wanted.magnitude, wanted.payload)
        if not good:
            counts["mismatch"] += 1
            error_log.write(
                f"{formats[a].name} -> {destination.name} {label} "
                f"input={raw:x} expected={prediction:x} actual={obtained:x}\n"
            )

    with output.with_suffix(".errors").open("w") as error_log:
        # Library conversions form one batch. A failed compiler-only probe
        # cannot prevent follow-up probes or interrupt the library coverage.
        invalid_cases = []
        with output.with_suffix(".inputs").open("w") as inputs, output.with_suffix(".answers").open("w") as answers:
            for (a, b), (supported, linked) in pairs.items():
                if not is_library(a, b):
                    continue
                source, destination = formats[a], formats[b]
                assert supported and linked, (source, destination)
                cases = {**source_cases(source), **boundary_cases(source, destination)}
                if profile == "full" and source.software and not source.decimal and source.bits == 16:
                    for raw in range(1 << 16):
                        cases.setdefault(raw, "exhaustive")
                invalid = []
                for raw, label in cases.items():
                    prediction = expected(source, destination, raw)
                    if prediction is None:
                        invalid.append(raw)
                        continue
                    stats[a, b][label] += 1
                    inputs.write(case_line(a, b, raw))
                    answers.write(f"{a} {b} {raw:x} {label} {prediction:x}\n")
                stats[a, b]["invalid_integer_candidate"] = len(invalid)
                invalid_cases.extend((a, b, label, raw) for label, raw in invalid_samples(source, invalid).items())
        with output.with_suffix(".inputs").open() as inputs, output.with_suffix(".actual").open("w") as actual:
            library_run = subprocess.run(command, stdin=inputs, stdout=actual, timeout=900)
        with output.with_suffix(".answers").open() as answers, output.with_suffix(".actual").open() as actual:
            for reference, observed in zip(answers, actual):
                a, b, raw, label, prediction = reference.split()
                inspect(int(a), int(b), int(raw, 16), label, int(prediction, 16), observed)

        terminate_input = "".join(case_line(a, b, raw) for a, b, _, raw in invalid_cases)
        termination_run = subprocess.run([*command, "terminate"], input=terminate_input,
                                         text=True, capture_output=True, timeout=120)
        termination_output = termination_run.stdout.splitlines()
        trap = {128 + signum for signum in (signal.SIGABRT, signal.SIGFPE, signal.SIGILL, signal.SIGTRAP)}
        for (a, b, label, raw), observed in zip(invalid_cases, termination_output):
            count = results[a, b]
            if int(observed) in trap:
                count["terminated"] += 1
                count["termination_" + label] += 1
            else:
                count["termination_failed"] += 1
                error_log.write(f"{formats[a].name} -> {formats[b].name} {label} input={raw:x} "
                                f"expected termination, got={observed}\n")
        for a, b, _, _ in invalid_cases:
            results[a, b]["termination_planned"] += 1

        native_cases = {}
        for (a, b), (_, linked) in pairs.items():
            if is_library(a, b) or not linked:
                continue
            source, destination = formats[a], formats[b]
            shared = (0, 1, 2, 42, Fraction(5, 4), Fraction(3, 2))
            values = dict.fromkeys(encode_source(source, Fraction(x)) for x in shared)
            native_cases[a, b] = [(a, b, raw, expected(source, destination, raw)) for raw in values]
            stats[a, b]["native_exact"] = len(values)

        def run_native(cases):
            inputs = "".join(case_line(a, b, raw) for a, b, raw, _ in cases)
            run = subprocess.run(command, input=inputs, text=True, capture_output=True, timeout=60)
            return run.stdout.splitlines(), run.returncode

        pending = [case for cases in native_cases.values() for case in cases]
        while pending:
            observed, code = run_native(pending)
            unconsumed = pending[len(observed):]
            for case, line in zip(pending, observed):
                a, b, raw, prediction = case
                inspect(a, b, raw, "native_exact", prediction, line)
            if not unconsumed:
                break
            a, b, raw, _ = unconsumed[0]
            results[a, b]["runtime_exit"] = code
            error_log.write(f"{formats[a].name} -> {formats[b].name} native_exact input={raw:x} exit={code}\n")
            pending = [case for case in unconsumed if case[:2] != (a, b)]

    with output.with_suffix(".csv").open("w", newline="") as report:
        writer = csv.writer(report)
        writer.writerow(["source", "destination", "scope", "syntax", "linked", "planned", "checked", "mismatch",
                         "runtime_exit", "invalid_integer_candidates", "termination_planned", "terminated",
                         "termination_failed", "case_counts", "termination_case_counts"])
        for (a, b), (supported, linked) in pairs.items():
            counts = stats[a, b]
            invalid = counts.pop("invalid_integer_candidate", 0)
            result = results[a, b]
            writer.writerow([
                formats[a].name, formats[b].name, "library" if is_library(a, b) else "compiler",
                int(supported), int(linked), sum(counts.values()), result["checked"], result["mismatch"],
                result["runtime_exit"], invalid, result["termination_planned"], result["terminated"],
                result["termination_failed"],
                " ".join(f"{label}={count}" for label, count in sorted(counts.items()) if count),
                " ".join(f"{label.removeprefix('termination_')}={count}" for label, count in sorted(result.items())
                         if label.startswith("termination_") and label not in ("termination_planned", "termination_failed")),
            ])

    terminated = sum(result["terminated"] for result in results.values())
    success = library_run.returncode == termination_run.returncode == 0 and terminated == len(invalid_cases)
    for scope, library_scope in (("library", True), ("compiler", False)):
        selected = [(a, b) for a, b in pairs if is_library(a, b) == library_scope]
        linked = sum(pairs[key][1] for key in selected)
        checked = sum(results[key]["checked"] for key in selected)
        planned = sum(sum(stats[key].values()) for key in selected)
        mismatches = sum(results[key]["mismatch"] for key in selected)
        runtime_errors = sum(bool(results[key]["runtime_exit"]) for key in selected)
        print(f"{len(formats)} types, {scope} {linked}/{len(selected)} linked pairs, "
              f"{checked}/{planned} checked cases, {mismatches} mismatches, "
              f"{runtime_errors} runtime errors", flush=True)
        if library_scope:
            success &= checked == planned and mismatches == 0
    print(f"{terminated}/{len(invalid_cases)} invalid conversions terminated", flush=True)
    return success

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--profile", choices=("boundary", "full"), default="boundary")
    parser.add_argument("--native-bfloat-pair", type=int, choices=range(7))
    parser.add_argument("--decimal-encoding", choices=("D", "P"), default="D")
    parser.add_argument("--software-bfloat", action="store_true")
    parser.add_argument("command", nargs=argparse.REMAINDER)
    arguments = parser.parse_args()
    if not arguments.command:
        parser.error("supply the cast driver or emulator command after the output")
    command = arguments.command
    if command[0] == "--":
        command = command[1:]
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    if arguments.native_bfloat_pair is not None:
        raise SystemExit(not check_bfloat_decimal(
            command, arguments.output, arguments.native_bfloat_pair, arguments.decimal_encoding, arguments.software_bfloat))
    raise SystemExit(not check_matrix(command, arguments.output, arguments.profile))


if __name__ == "__main__":
    main()
