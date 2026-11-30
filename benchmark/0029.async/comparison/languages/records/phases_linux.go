// Linux-only instrumentation for the optional batch-latency runner.
package main

import (
	"fmt"
	"os"
	"runtime"
	"syscall"
	"time"
	"unsafe"
)

// cpuClock reads CLOCK_PROCESS_CPUTIME_ID or CLOCK_THREAD_CPUTIME_ID in nanoseconds.
func cpuClock(identifier uintptr) int64 {
	var ts syscall.Timespec
	_, _, err := syscall.RawSyscall(syscall.SYS_CLOCK_GETTIME, identifier, uintptr(unsafe.Pointer(&ts)), 0)
	if err != 0 {
		panic(err)
	}
	return ts.Nano()
}

func init() {
	if os.Getenv("FAST_IO_BENCH_PHASES") == "" {
		return
	}
	phaseBegin = func() (func(), func()) {
		runtime.LockOSThread()
		issuer, process, start := cpuClock(3), cpuClock(2), time.Now()
		var returned time.Duration
		return func() { returned = time.Since(start) }, func() {
			elapsed := time.Since(start)
			mainCPU, allCPU := cpuClock(3)-issuer, cpuClock(2)-process
			runtime.UnlockOSThread()
			fmt.Printf("phase,%d,%d,%d,%d\n", returned.Nanoseconds(), elapsed.Nanoseconds(), mainCPU, allCPU)
		}
	}
}
