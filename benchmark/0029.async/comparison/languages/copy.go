// Copies one regular file per goroutine using the standard library's io.Copy.
package main

import (
	"fmt"
	"io"
	"os"
	"strconv"
	"sync"
	"time"
)

// The driver selects these flags once, before creating any goroutines.
var outputMode = os.O_WRONLY
var outputPermissions os.FileMode

// Each lane owns independent file descriptions and copies through logical EOF.
func lane(directory string, i int) {
	in, err := os.Open(fmt.Sprintf("%s/in-%d", directory, i))
	if err != nil {
		panic(err)
	}
	defer in.Close()
	out, err := os.OpenFile(fmt.Sprintf("%s/out-%d", directory, i), outputMode, outputPermissions)
	if err != nil {
		panic(err)
	}
	defer out.Close()
	if _, err = io.Copy(out, in); err != nil {
		panic(err)
	}
}

// counterWindow synchronizes Linux perf stat with exactly the same timed loop as the C++ driver.
func counterWindow() func(string) {
	control := os.Getenv("FAST_IO_BENCH_CONTROL")
	if control == "" {
		return func(string) {}
	}
	var command, reply uintptr
	if _, err := fmt.Sscanf(control, "%d,%d", &command, &reply); err != nil {
		panic(err)
	}
	out, in := os.NewFile(command, "perf-control"), os.NewFile(reply, "perf-ack")
	return func(value string) {
		if _, err := io.WriteString(out, value+"\n"); err != nil {
			panic(err)
		}
		var c [1]byte
		for c[0] != '\n' {
			if _, err := io.ReadFull(in, c[:]); err != nil {
				panic(err)
			}
		}
	}
}

func main() {
	lanes, err := strconv.Atoi(os.Args[2])
	if err != nil {
		panic(err)
	}
	repeats, err := strconv.Atoi(os.Args[3])
	if err != nil {
		panic(err)
	}
	// Select equal destination access and creation semantics before starting the clock.
	switch os.Getenv("FAST_IO_BENCH_COPY_DESTINATION") {
	case "", "write-only-existing":
	case "read-write-existing":
		outputMode = os.O_RDWR
	case "write-only-create":
		outputMode = os.O_WRONLY | os.O_CREATE
		outputPermissions = 0664
	default:
		panic("unrecognized FAST_IO_BENCH_COPY_DESTINATION")
	}
	batch := func() {
		var tasks sync.WaitGroup
		for i := 0; i < lanes; i++ {
			tasks.Go(func() { lane(os.Args[1], i) })
		}
		tasks.Wait()
	}
	// The first-copy trial times the first open in a new process.
	if os.Getenv("FAST_IO_BENCH_FIRST_COPY") == "" {
		batch()
	} else {
		fmt.Fprintln(os.Stderr, "fast_io-bench first copy, no warmup")
	}
	count := counterWindow()
	count("enable")
	start := time.Now()
	for i := 0; i < repeats; i++ {
		batch()
	}
	elapsed := time.Since(start).Seconds()
	count("disable")
	fmt.Println(elapsed)
}
