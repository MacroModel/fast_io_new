// Cross-runtime comparison of Go standard-library transformations with the public fast_io operations.
package main

/*
#include "meter.h"
*/
import "C"

import (
	"bufio"
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/pem"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

var dataKey = func() []byte {
	out := make([]byte, 32)
	for i := range out {
		out[i] = byte(i)
	}
	return out
}()
var iv = []byte{0x45, 0x67, 0x89, 0xab, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xfc}
var malformed = errors.New("invalid wire data")

// convert uses independent standard library implementations on the complete input of one stage.
func convert(p []byte, kind byte, reverse bool, key *rsa.PrivateKey) ([]byte, error) {
	switch kind {
	case 'A':
		block, err := aes.NewCipher(dataKey)
		if err != nil {
			return nil, err
		}
		out := make([]byte, len(p))
		cipher.NewCTR(block, iv).XORKeyStream(out, p)
		return out, nil
	case 'B':
		if reverse {
			out := make([]byte, base64.StdEncoding.DecodedLen(len(p)))
			n, err := base64.StdEncoding.Strict().Decode(out, p)
			if bytes.ContainsAny(p, "\r\n") {
				return nil, malformed
			}
			return out[:n], err
		}
		out := make([]byte, base64.StdEncoding.EncodedLen(len(p)))
		base64.StdEncoding.Encode(out, p)
		return out, nil
	case 'U':
		if reverse {
			if len(p)%2 != 0 {
				return nil, malformed
			}
			words := make([]uint16, len(p)/2)
			for i := range words {
				words[i] = binary.LittleEndian.Uint16(p[2*i:])
			}
			for i := 0; i < len(words); i++ {
				u := words[i]
				if 0xd800 <= u && u < 0xe000 {
					if u >= 0xdc00 || i+1 == len(words) || words[i+1] < 0xdc00 || words[i+1] >= 0xe000 {
						return nil, malformed
					}
					i++
				}
			}
			return []byte(string(utf16.Decode(words))), nil
		}
		if !utf8.Valid(p) {
			return nil, malformed
		}
		words := utf16.Encode([]rune(string(p)))
		out := make([]byte, 2*len(words))
		for i, u := range words {
			binary.LittleEndian.PutUint16(out[2*i:], u)
		}
		return out, nil
	case 'R':
		width := 190
		if reverse {
			width = 256
			if len(p)%width != 0 {
				return nil, malformed
			}
		}
		out := make([]byte, 0, ((len(p)+width-1)/width)*256)
		for len(p) > 0 {
			n := min(width, len(p))
			var part []byte
			var err error
			if reverse {
				part, err = rsa.DecryptOAEP(sha256.New(), rand.Reader, key, p[:n], nil)
			} else {
				part, err = rsa.EncryptOAEP(sha256.New(), rand.Reader, &key.PublicKey, p[:n], nil)
			}
			if err != nil {
				return nil, err
			}
			out = append(out, part...)
			p = p[n:]
		}
		return out, nil
	}
	panic("unknown stage")
}

// chain executes the declared plaintext-to-wire sequence or its inverse.
func chain(data []byte, plan string, reverse bool, key *rsa.PrivateKey) ([]byte, error) {
	if plan == "-" {
		return data, nil
	}
	var err error
	for i := range len(plan) {
		j := i
		if reverse {
			j = len(plan) - 1 - i
		}
		data, err = convert(data, plan[j], reverse, key)
		if err != nil {
			return nil, err
		}
	}
	return data, nil
}

// invoke applies a real goroutine boundary to the marked read or write operation.
func invoke(mark bool, f func() ([]byte, error)) ([]byte, error) {
	if !mark {
		return f()
	}
	type completion struct {
		b []byte
		e error
	}
	done := make(chan completion, 1)
	go func() { b, e := f(); done <- completion{b, e} }()
	r := <-done
	return r.b, r.e
}

// printRecords implements both a typed append path and Go's structural fmt formatter.
func printRecords(n int, formatter bool) []byte {
	var out bytes.Buffer
	out.Grow(41 * n)
	for i := range n {
		if formatter {
			fmt.Fprintf(&out, "%s%s%s%s%s%s%s%d %d %d %s\n", "AA", "BBB", "|", "CCCC", "|", "D", "::", 123, 456, 100000+i%900000, "汉🙂")
		} else {
			out.WriteString("AABBB|CCCC|D::123 456 ")
			out.Write(strconv.AppendInt(nil, int64(100000+i%900000), 10))
			out.WriteString(" 汉🙂\n")
		}
	}
	return out.Bytes()
}

// scanRecords checks all token boundaries, channel-specific field values and assigned numbers.
func scanRecords(data []byte, n int) bool {
	for i := range n {
		line, rest, ok := bytes.Cut(data, []byte{'\n'})
		if !ok {
			return false
		}
		data = rest
		if !bytes.HasPrefix(line, []byte("AA")) {
			return false
		}
		b, r, ok := bytes.Cut(line[2:], []byte{'|'})
		if !ok || string(b) != "BBB" {
			return false
		}
		c, r, ok := bytes.Cut(r, []byte{'|'})
		if !ok || string(c) != "CCCC" || !bytes.HasPrefix(r, []byte("D::")) {
			return false
		}
		parts := bytes.Fields(r[3:])
		if len(parts) != 4 || string(parts[3]) != "汉🙂" {
			return false
		}
		for j, want := range []int{123, 456, 100000 + i%900000} {
			got, err := strconv.Atoi(string(parts[j]))
			if err != nil || got != want {
				return false
			}
		}
	}
	return len(data) == 0
}

func main() {
	keyBytes, err := os.ReadFile(os.Args[1])
	if err != nil {
		panic(err)
	}
	block, _ := pem.Decode(keyBytes)
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		panic(err)
	}
	key := parsed.(*rsa.PrivateKey)
	fd := C.matrix_meter()
	defer C.close(fd)
	in := bufio.NewScanner(os.Stdin)
	for in.Scan() {
		fields := strings.Fields(in.Text())
		if len(fields) != 8 {
			panic("request")
		}
		op, src, dst := fields[0], fields[2], fields[3]
		mark, _ := strconv.Atoi(fields[1])
		n, _ := strconv.Atoi(fields[4])
		reps, _ := strconv.Atoi(fields[5])
		wire, err := os.ReadFile(fields[6])
		if err != nil {
			panic(err)
		}
		var out []byte
		logical := 0
		valid := true
		start := C.matrix_begin(fd)
		for range reps {
			switch op {
			case "print", "fmt":
				out, err = invoke(mark&2 != 0, func() ([]byte, error) { return chain(printRecords(n, op == "fmt"), dst, false, key) })
			case "scan", "transmit", "reject":
				var p []byte
				p, err = invoke(mark&1 != 0, func() ([]byte, error) { return chain(wire, src, true, key) })
				if err == nil {
					if op == "scan" {
						valid = valid && scanRecords(p, n)
					} else {
						logical = len(p)
						out, err = invoke(mark&2 != 0, func() ([]byte, error) {
							if dst == "-" {
								return bytes.Clone(p), nil
							}
							return chain(p, dst, false, key)
						})
					}
				}
			case "to", "fmt-to":
				for i := range n {
					v := 1000 + i%1000
					var number string
					if op == "fmt-to" {
						number = fmt.Sprintf("%d%d%d", 1, 23, v)
					} else {
						number = "123" + strconv.Itoa(v)
					}
					x, e := strconv.Atoi(number)
					if e != nil || x != 1231000+i%1000 {
						valid = false
					}
				}
			default:
				panic("operation")
			}
			if op == "reject" {
				valid = valid && err != nil
			} else if err != nil {
				valid = false
			}
		}
		cycles := C.matrix_end(fd, &start)
		if err := os.WriteFile(fields[7], out, 0600); err != nil {
			panic(err)
		}
		flag := 0
		if valid {
			flag = 1
		}
		fmt.Println(start.ns, cycles, flag, logical, len(out))
	}
	if err := in.Err(); err != nil {
		panic(err)
	}
}
