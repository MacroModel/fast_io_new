package main

import (
	"fmt"
	"os"
	"runtime"
	"strconv"
	"time"
)

type pair struct{ a, b uint32 }

func convert(p pair) uint64 {
	var text [16]byte
	s := strconv.AppendUint(text[:0], uint64(p.a), 10)
	s = strconv.AppendUint(s, uint64(p.b), 10)
	v, err := strconv.ParseUint(string(s), 10, 32)
	if err != nil {
		panic(err)
	}
	return v
}
func main() {
	runtime.GOMAXPROCS(1)
	n, _ := strconv.Atoi(os.Args[2])
	s := uint32(31337)
	var sum uint64
	async := os.Args[1] == "async"
	ch := make(chan pair)
	reply := make(chan uint64)
	if async {
		go func() {
			for p := range ch {
				reply <- convert(p)
			}
		}()
	}
	start := time.Now()
	for i := 0; i < n; i++ {
		s = s*1664525 + 1013904223
		p := pair{1 + (s>>16)%9, s % 10000}
		if async {
			ch <- p
			sum += <-reply
		} else {
			sum += convert(p)
		}
	}
	elapsed := time.Since(start)
	close(ch)
	fmt.Printf("%d,%d,%d\n", n, sum, elapsed.Nanoseconds())
}
