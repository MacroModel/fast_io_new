"""Emit the byte-oriented NIST AESAVS and SHAVS known-answer cases."""
import re
import sys
from pathlib import PurePosixPath
from zipfile import ZipFile


def records(raw):
    """Separate vectors while preserving the fields of each published record."""
    return (dict(re.findall(r"^([A-Za-z_]+)\s*=\s*([\da-fA-F]*)\s*$", block, re.M))
            for block in re.split(r"\n\s*\n", raw.replace("\r", "")))


with ZipFile(sys.argv[1]) as archive:
    for name in sorted(archive.namelist()):
        if not PurePosixPath(name).name.startswith("ECB") or not name.endswith(".rsp"):
            continue
        for case in records(archive.read(name).decode("ascii")):
            if {"KEY", "PLAINTEXT", "CIPHERTEXT"} <= case.keys():
                print("AES", case["KEY"], case["PLAINTEXT"], case["CIPHERTEXT"])

with ZipFile(sys.argv[2]) as archive:
    for name in sorted(archive.namelist()):
        match = re.fullmatch(r"(SHA[\d_]+?)(?:ShortMsg|LongMsg)\.rsp", PurePosixPath(name).name)
        if not match:
            continue
        for case in records(archive.read(name).decode("ascii")):
            if {"Len", "Msg", "MD"} <= case.keys():
                n = int(case["Len"])
                assert n % 8 == 0
                assert len(case["Msg"]) == n // 4 or n == 0
                print(match[1], case["Msg"] if n else "-", case["MD"])
