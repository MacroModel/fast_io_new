#pragma once
#include <linux/perf_event.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/ioctl.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

/** @brief Reads a monotonic raw timestamp in nanoseconds. */
static inline uint64_t matrix_ns(void)
{
	struct timespec t;
	if (clock_gettime(CLOCK_MONOTONIC_RAW, &t)) { abort(); }
	return (uint64_t)t.tv_sec * 1000000000ull + (uint64_t)t.tv_nsec;
}

/** @brief Opens hardware cycle counting for a given thread/CPU selection. */
static inline int matrix_meter_for(int pid, int cpu)
{
	#ifdef FAST_IO_MATRIX_PROFILE
	// VTune owns the PMU for profiling. Standalone throughput rows always require real group counts.
	(void)pid;
	(void)cpu;
	return -1;
#endif
	struct perf_event_attr attr = {};
	attr.size = sizeof(attr);
	attr.type = PERF_TYPE_HARDWARE;
	attr.config = PERF_COUNT_HW_CPU_CYCLES;
	attr.disabled = 1;
	attr.exclude_hv = 1;
	attr.read_format = PERF_FORMAT_TOTAL_TIME_ENABLED | PERF_FORMAT_TOTAL_TIME_RUNNING;
	int fd = (int)syscall(SYS_perf_event_open, &attr, pid, cpu, -1, PERF_FLAG_FD_CLOEXEC);
	if (fd < 0) { perror("perf_event_open"); abort(); }
	return fd;
}

/** @brief Includes all language runtime workers on the assigned CPU. */
static inline int matrix_meter(void)
{
#ifdef FAST_IO_MATRIX_PROFILE
	return -1;
#else
	return matrix_meter_for(-1, atoi(getenv("MATRIX_CPU")));
#endif
}

struct matrix_measurement
{
	uint64_t ns;
	uint64_t enabled;
	uint64_t running;
};

/** @brief Captures the cumulative PMU times before starting a row's independent measurement. */
static inline struct matrix_measurement matrix_begin(int fd)
{
	struct matrix_measurement sample = {0, 0, 0};
	if (fd >= 0)
	{
		uint64_t before[3];
		if (ioctl(fd, PERF_EVENT_IOC_RESET, 0) || read(fd, before, sizeof(before)) != sizeof(before) ||
			ioctl(fd, PERF_EVENT_IOC_ENABLE, 0))
		{
			abort();
		}
		sample.enabled = before[1];
		sample.running = before[2];
	}
	sample.ns = matrix_ns();
	return sample;
}

/** @brief Stops and verifies a hardware window, rejecting multiplexing beyond one percent. */
static inline uint64_t matrix_end(int fd, struct matrix_measurement *sample)
{
	sample->ns = matrix_ns() - sample->ns;
	if (fd < 0) { return 0; }
	uint64_t after[3];
	if (ioctl(fd, PERF_EVENT_IOC_DISABLE, 0) || read(fd, after, sizeof(after)) != sizeof(after))
	{
		abort();
	}
	// PERF_EVENT_IOC_RESET resets the cycle count. Enabled and running time remain cumulative.
	uint64_t enabled = after[1] - sample->enabled;
	uint64_t running = after[2] - sample->running;
	if (!after[0] || !running || running < enabled - enabled / 100)
	{
		fprintf(stderr, "Invalid cycle window: enabled=%llu ns, running=%llu ns\n",
			    (unsigned long long)enabled, (unsigned long long)running);
		abort();
	}
	return after[0];
}
