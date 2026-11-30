// Buffered file format and scan with an independent goroutine per lane.
package main

import (
	"bufio"
	"bytes"
	"fmt"
	"os"
	"strconv"
	"sync"
	"time"
)

// Write one verified-width record straight into the writer's available capacity.
func printIntoBuffer(w *bufio.Writer, n int) {
	for i := 0; i < n; i++ {
		if w.Available() < 15 {
			if err := w.Flush(); err != nil {
				panic(err)
			}
		}
		record := append(w.AvailableBuffer(), "123 "...)
		record = strconv.AppendInt(record, int64(100000+i%900000), 10)
		record = append(record, " 456\n"...)
		if _, err := w.Write(record); err != nil {
			panic(err)
		}
	}
}

func lane(mode, directory string, index, n int, direct bool) {
	var err error
	if mode == "print" {
		f, e := os.Create(fmt.Sprintf("%s/out-%d", directory, index))
		if e != nil {
			panic(e)
		}
		w := bufio.NewWriterSize(f, 131072)
		if direct {
			printIntoBuffer(w, n)
		} else {
			record := make([]byte, 0, 32)
			for i := 0; i < n; i++ {
				record = append(record[:0], "123 "...)
				record = strconv.AppendInt(record, int64(100000+i%900000), 10)
				record = append(record, " 456\n"...)
				if _, err = w.Write(record); err != nil {
					panic(err)
				}
			}
		}
		if err = w.Flush(); err != nil {
			panic(err)
		}
		if err = f.Close(); err != nil {
			panic(err)
		}
	} else {
		f, e := os.Open(fmt.Sprintf("%s/in-%d", directory, index))
		if e != nil {
			panic(e)
		}
		s := bufio.NewScanner(f)
		s.Buffer(make([]byte, 131072), 131072)
		i := 0
		for s.Scan() {
			fields := bytes.Fields(s.Bytes())
			if len(fields) != 3 {
				panic("fields")
			}
			for j, want := range []int{123, 100000 + i%900000, 456} {
				v, e := strconv.Atoi(string(fields[j]))
				if e != nil || v != want {
					panic("value")
				}
			}
			i++
		}
		if s.Err() != nil || i != n {
			panic("record count")
		}
		if err = f.Close(); err != nil {
			panic(err)
		}
	}
}

// Optional Linux benchmark hook for OS-thread and whole-process CPU accounting.
var phaseBegin func() (func(), func())

func main() {
	a := os.Args
	direct := len(a) > 1 && a[1] == "available"
	if direct {
		a = a[1:]
	}
	lanes, _ := strconv.Atoi(a[3])
	n, _ := strconv.Atoi(a[4])
	rep, _ := strconv.Atoi(a[5])
	batch := func() {
		var issued, done func()
		if phaseBegin != nil {
			issued, done = phaseBegin()
		}
		var wg sync.WaitGroup
		for i := 0; i < lanes; i++ {
			wg.Add(1)
			go func(k int) { defer wg.Done(); lane(a[1], a[2], k, n, direct) }(i)
		}
		if issued != nil {
			issued()
		}
		wg.Wait()
		if done != nil {
			done()
		}
	}
	batch()
	start := time.Now()
	for i := 0; i < rep; i++ {
		batch()
	}
	fmt.Printf("%.9f\n", time.Since(start).Seconds())
}
