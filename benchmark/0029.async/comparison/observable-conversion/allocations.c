/** @file @brief Counts allocator requests in a linked Linux benchmark independently of the timed executable.
 * @details Link with GNU --wrap for the six entry points below. Subtracting two record counts
 * removes fixed startup allocations. Byte totals use requested sizes before allocator rounding.
 */
#include <stddef.h>
#include <stdatomic.h>
#include <stdio.h>

static _Atomic unsigned long long requests, releases, requested_bytes;
extern void *__real_malloc(size_t);
extern void *__real_calloc(size_t, size_t);
extern void *__real_realloc(void *, size_t);
extern void __real_free(void *);
extern int __real_posix_memalign(void **, size_t, size_t);
extern void *__real_aligned_alloc(size_t, size_t);

/** @brief Counts a request without introducing a dependency on another allocator. */
static inline void request(size_t size)
{
	atomic_fetch_add_explicit(&requests, 1, memory_order_relaxed);
	atomic_fetch_add_explicit(&requested_bytes, size, memory_order_relaxed);
}

/** @brief Counts ordinary coroutine frames and unaligned byte storage. */
void *__wrap_malloc(size_t size)
{
	request(size);
	return __real_malloc(size);
}

/** @brief Counts a zero-initialized allocation with its requested aggregate size. */
void *__wrap_calloc(size_t count, size_t size)
{
	request(count * size);
	return __real_calloc(count, size);
}

/** @brief Counts a resize even when the allocator reuses the original pointer. */
void *__wrap_realloc(void *original, size_t size)
{
	request(size);
	return __real_realloc(original, size);
}

/** @brief Counts each release of a non-null address. */
void __wrap_free(void *pointer)
{
	if (pointer)
		atomic_fetch_add_explicit(&releases, 1, memory_order_relaxed);
	__real_free(pointer);
}

/** @brief Includes over-aligned cursor and capture allocation requests. */
int __wrap_posix_memalign(void **pointer, size_t alignment, size_t size)
{
	request(size);
	return __real_posix_memalign(pointer, alignment, size);
}

/** @brief Includes callers of the C aligned allocation entry point. */
void *__wrap_aligned_alloc(size_t alignment, size_t size)
{
	request(size);
	return __real_aligned_alloc(alignment, size);
}

/** @brief Emits request, release and byte totals after the measured loop. */
__attribute__((destructor)) static void report(void)
{
	fprintf(stderr, "%llu,%llu,%llu\n", (unsigned long long)requests, (unsigned long long)releases,
		(unsigned long long)requested_bytes);
}
