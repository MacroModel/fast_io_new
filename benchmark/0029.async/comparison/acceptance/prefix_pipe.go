// The Go control uses a reusable goroutine to write an immutable prefix while
// the issuer encodes the suffix. The Linux harness gives it the same pipe,
// record sequence, single producer core and validating reader as the C++ runs.
package main

import (
	"fmt"
	"os"
	"runtime"
	"strconv"
	"syscall"
	"time"
	"unsafe"
)

// threadNS measures the issuing OS thread even when the poller uses another thread.
func threadNS() int64 {
	var t syscall.Timespec
	_, _, err := syscall.RawSyscall(syscall.SYS_CLOCK_GETTIME, 3, uintptr(unsafe.Pointer(&t)), 0)
	if err != 0 {
		panic(err)
	}
	return t.Sec*1000000000 + t.Nsec
}

// writeAll retains the uncommitted suffix after every short write.
func writeAll(out *os.File, p []byte) {
	for len(p) != 0 {
		n, err := out.Write(p)
		if err != nil {
			panic(err)
		}
		if n == 0 {
			panic("empty write")
		}
		p = p[n:]
	}
}

func main() {
	records, err := strconv.Atoi(os.Args[2])
	if err != nil {
		panic(err)
	}
	var out *os.File
	if os.Args[1][0] == '/' {
		out, err = os.OpenFile(os.Args[1], os.O_WRONLY|syscall.O_NONBLOCK, 0)
	} else {
		var fd int
		fd, err = strconv.Atoi(os.Args[1])
		out = os.NewFile(uintptr(fd), "prefix-pipe")
	}
	if err != nil {
		panic(err)
	}
	runtime.GOMAXPROCS(1)
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	prefix, suffix := make([]byte, 4096), make([]byte, 2048)
	for i := range prefix {
		prefix[i] = byte(i & 127)
	}
	submit, complete := make(chan struct{}, 1), make(chan struct{}, 1)
	go func() {
		for range submit {
			writeAll(out, prefix)
			complete <- struct{}{}
		}
	}()
	var issue time.Duration
	var samples uint64
	cpu, begin := threadNS(), time.Now()
	for i := 0; i < records; i++ {
		sample := i&63 == 0
		var t time.Time
		if sample {
			t = time.Now()
		}
		submit <- struct{}{}
		if sample {
			issue += time.Since(t)
			samples++
		}
		state := uint32(1 + i%8)
		for j := range suffix {
			state ^= state << 13
			state ^= state >> 17
			state ^= state << 5
			suffix[j] = byte(state & 127)
		}
		<-complete
		writeAll(out, suffix)
	}
	elapsed, thread := time.Since(begin), threadNS()-cpu
	close(submit)
	if err := out.Close(); err != nil {
		panic(err)
	}
	fmt.Printf("%d %d %d %d %d\n", records, elapsed.Nanoseconds(), thread, issue.Nanoseconds(), samples)
}
