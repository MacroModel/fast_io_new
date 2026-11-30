// Echoes each inherited stream to EOF through Go's standard file and poll runtime.
package main

import (
	"fmt"
	"io"
	"os"
	"strconv"
	"sync"
)

// serve owns one pair of handles and checks the complete count once the client signals EOF.
func serve(in, out, target int) {
	src := os.NewFile(uintptr(in), "echo-input")
	dst := src
	if in != out {
		dst = os.NewFile(uintptr(out), "echo-output")
		defer dst.Close()
	}
	defer src.Close()
	n, err := io.Copy(dst, src)
	if err != nil || n != int64(target) {
		panic(fmt.Sprintf("echo %d of %d: %v", n, target, err))
	}
}

func main() {
	if len(os.Args) != 5 && len(os.Args) != 19 {
		os.Exit(2)
	}
	n, err := strconv.Atoi(os.Args[2])
	if err != nil {
		panic(err)
	}
	var jobs sync.WaitGroup
	for arg := 3; arg < len(os.Args); arg += 2 {
		in, err1 := strconv.Atoi(os.Args[arg])
		out, err2 := strconv.Atoi(os.Args[arg+1])
		if err1 != nil || err2 != nil {
			panic("invalid descriptor")
		}
		jobs.Go(func() { serve(in, out, n) })
	}
	jobs.Wait()
}
