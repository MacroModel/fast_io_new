#pragma once

#if !defined(__AVR__) && !defined(__MSDOS__) && !defined(__pdp11__) && !defined(__wasi__) && \
	!defined(__SINGLE_THREAD__) && __has_include(<atomic>)
#include <atomic>
#define FAST_IO_HAS_HOSTED_PARALLEL_SCHEDULER 1
#endif

#if defined(FAST_IO_HAS_HOSTED_PARALLEL_SCHEDULER) && !defined(_WIN32) && __has_include(<pthread.h>)
#include <pthread.h>
#include <unistd.h>
#if (defined(__APPLE__) || defined(__FreeBSD__) || defined(__NetBSD__) || defined(__OpenBSD__)) && \
	__has_include(<sys/sysctl.h>)
#include <sys/types.h>
#include <sys/sysctl.h>
#endif
#endif

namespace fast_io
{

namespace details::scheduler_os
{

#if defined(__linux__)
inline ::std::size_t parse_linux_cache_size_file(char const *path) noexcept
{
#if defined(__NR_openat) && defined(__NR_read) && defined(__NR_close)
	int const fd{::fast_io::system_call<__NR_openat, int>(-100 /*AT_FDCWD*/, path, 0 /*O_RDONLY*/, 0)};
	if (fd < 0)
	{
		return 0u;
	}
	char buf[32]{};
	auto const n{::fast_io::system_call<__NR_read, ::std::ptrdiff_t>(fd, buf, sizeof(buf) - 1u)};
	::fast_io::system_call<__NR_close, int>(fd);
	if (n <= 0)
	{
		return 0u;
	}
	::std::size_t val{};
	::std::size_t i{};
	while (i < static_cast<::std::size_t>(n) && buf[i] >= '0' && buf[i] <= '9')
	{
		val = val * 10u + static_cast<::std::size_t>(buf[i] - '0');
		++i;
	}
	if (i < static_cast<::std::size_t>(n))
	{
		if (buf[i] == 'K' || buf[i] == 'k')
		{
			val <<= 10u;
		}
		else if (buf[i] == 'M' || buf[i] == 'm')
		{
			val <<= 20u;
		}
	}
	return val;
#else
	(void)path;
	return 0u;
#endif
}

inline ::std::size_t parse_linux_online_max_id(char const *path) noexcept
{
#if defined(__NR_openat) && defined(__NR_read) && defined(__NR_close)
	int const fd{::fast_io::system_call<__NR_openat, int>(-100 /*AT_FDCWD*/, path, 0 /*O_RDONLY*/, 0)};
	if (fd < 0)
	{
		return 1u;
	}
	char buf[64]{};
	auto const n{::fast_io::system_call<__NR_read, ::std::ptrdiff_t>(fd, buf, sizeof(buf) - 1u)};
	::fast_io::system_call<__NR_close, int>(fd);
	if (n <= 0)
	{
		return 1u;
	}
	::std::size_t last_num{};
	bool in_num{};
	::std::size_t cur{};
	for (::std::ptrdiff_t i{}; i < n; ++i)
	{
		char const c{buf[i]};
		if (c >= '0' && c <= '9')
		{
			cur = in_num ? (cur * 10u + static_cast<::std::size_t>(c - '0')) : static_cast<::std::size_t>(c - '0');
			in_num = true;
			last_num = cur;
		}
		else
		{
			in_num = false;
		}
	}
	return last_num + 1u;
#else
	(void)path;
	return 1u;
#endif
}
#endif

inline cache_numa_topology_info detect_hardware_topology_uncached() noexcept
{
	cache_numa_topology_info info{};
#if defined(_WIN32) && !defined(__WINE__) && !defined(__CYGWIN__)
	::fast_io::win32::system_info si{};
	::fast_io::win32::GetSystemInfo(__builtin_addressof(si));
	info.logical_cpus = si.dwNumberOfProcessors != 0u ? static_cast<::std::size_t>(si.dwNumberOfProcessors) : 1u;
	info.numa_nodes = 1u;
	info.non_temporal_threshold_bytes = info.l3_bytes / 2u;
#elif defined(FAST_IO_HAS_HOSTED_PARALLEL_SCHEDULER)
#if defined(_SC_NPROCESSORS_ONLN)
	long const ncpu{::sysconf(_SC_NPROCESSORS_ONLN)};
	if (ncpu > 0)
	{
		info.logical_cpus = static_cast<::std::size_t>(ncpu);
	}
#endif
#if defined(__linux__)
	::std::size_t const nodes{parse_linux_online_max_id("/sys/devices/system/node/online")};
	if (nodes >= 1u && nodes <= 64u)
	{
		info.numa_nodes = nodes;
	}
	::std::size_t const l1{parse_linux_cache_size_file("/sys/devices/system/cpu/cpu0/cache/index0/size")};
	::std::size_t const l2{parse_linux_cache_size_file("/sys/devices/system/cpu/cpu0/cache/index2/size")};
	::std::size_t const l3{parse_linux_cache_size_file("/sys/devices/system/cpu/cpu0/cache/index3/size")};
	if (l1 != 0u)
	{
		info.l1d_bytes = l1;
	}
	if (l2 != 0u)
	{
		info.l2_bytes = l2;
	}
	if (l3 != 0u)
	{
		info.l3_bytes = l3;
	}
#elif defined(__APPLE__) && __has_include(<sys/sysctl.h>)
	::std::size_t l3{};
	::std::size_t sz{sizeof(l3)};
	if (::sysctlbyname("hw.l3cachesize", __builtin_addressof(l3), __builtin_addressof(sz), nullptr, 0u) == 0 && l3 != 0u)
	{
		info.l3_bytes = l3;
	}
#endif
	info.non_temporal_threshold_bytes = info.l3_bytes >= (4u * 1024u * 1024u)
											? (info.l3_bytes / 2u)
											: (8u * 1024u * 1024u);
#endif
	return info;
}

inline cache_numa_topology_info const &cached_hardware_topology() noexcept
{
	static cache_numa_topology_info const cached{detect_hardware_topology_uncached()};
	return cached;
}

inline ::std::size_t current_numa_node_os() noexcept
{
#if defined(__linux__) && defined(__NR_getcpu)
	unsigned cpu{};
	unsigned node{};
	if (::fast_io::system_call<__NR_getcpu, int>(__builtin_addressof(cpu), __builtin_addressof(node), nullptr) == 0)
	{
		return static_cast<::std::size_t>(node);
	}
#endif
	return 0u;
}

inline bool bind_vma_to_numa_node([[maybe_unused]] void *addr, [[maybe_unused]] ::std::size_t bytes, [[maybe_unused]] ::std::size_t node) noexcept
{
#if defined(__linux__) && defined(__NR_mbind)
	auto const &topo{cached_hardware_topology()};
	if (topo.numa_nodes <= 1u || node >= 64u || addr == nullptr || bytes == 0u)
	{
		return true;
	}
	unsigned long nodemask{1UL << static_cast<unsigned>(node)};
	// MPOL_PREFERRED (1) binds allocation preference to `node` without OOM-killing on node exhaustion.
	auto const r{::fast_io::system_call<__NR_mbind, long>(
		addr, bytes, 1UL /*MPOL_PREFERRED*/, __builtin_addressof(nodemask), 65UL, 0u)};
	return r == 0;
#else
	return true;
#endif
}

inline void *aligned_numa_alloc(::std::size_t node, ::std::size_t bytes, ::std::size_t align) noexcept
{
	if (bytes == 0u)
	{
		return nullptr;
	}
	if (align < sizeof(void *))
	{
		align = sizeof(void *);
	}
#if !defined(_WIN32) && !defined(__MSDOS__) && !defined(__wasi__) && defined(MAP_PRIVATE) && \
	(defined(MAP_ANONYMOUS) || defined(MAP_ANON))
	if (bytes >= (256u * 1024u) && align <= 4096u)
	{
		int flags{MAP_PRIVATE};
#if defined(MAP_ANONYMOUS)
		flags |= MAP_ANONYMOUS;
#else
		flags |= MAP_ANON;
#endif
		void *p{::mmap(nullptr, bytes, PROT_READ | PROT_WRITE, flags, -1, 0)};
		if (p != MAP_FAILED) [[likely]]
		{
#if defined(MADV_HUGEPAGE)
			if (bytes >= (2u * 1024u * 1024u))
			{
				(void)::madvise(p, bytes, MADV_HUGEPAGE);
			}
#endif
			(void)bind_vma_to_numa_node(p, bytes, node);
			return p;
		}
	}
#endif
	// Cache-line aligned heap fallback storing raw base pointer right before aligned payload.
	::std::size_t const total{bytes + align + sizeof(void *)};
#if FAST_IO_HAS_BUILTIN(__builtin_malloc)
	void *raw{__builtin_malloc(total)};
#else
	void *raw{::std::malloc(total)};
#endif
	if (raw == nullptr) [[unlikely]]
	{
		return nullptr;
	}
	::std::uintptr_t const start{reinterpret_cast<::std::uintptr_t>(raw) + sizeof(void *)};
	::std::uintptr_t const aligned{(start + (align - 1u)) & ~(static_cast<::std::uintptr_t>(align) - 1u)};
	reinterpret_cast<void **>(aligned)[-1] = raw;
	return reinterpret_cast<void *>(aligned);
}

inline void aligned_numa_free(void *ptr, ::std::size_t bytes, ::std::size_t align) noexcept
{
	if (ptr == nullptr)
	{
		return;
	}
	if (align < sizeof(void *))
	{
		align = sizeof(void *);
	}
#if !defined(_WIN32) && !defined(__MSDOS__) && !defined(__wasi__) && defined(MAP_PRIVATE) && \
	(defined(MAP_ANONYMOUS) || defined(MAP_ANON))
	if (bytes >= (256u * 1024u) && align <= 4096u)
	{
		(void)::munmap(ptr, bytes);
		return;
	}
#else
	(void)bytes;
#endif
	void *raw{reinterpret_cast<void **>(ptr)[-1]};
#if FAST_IO_HAS_BUILTIN(__builtin_free)
	__builtin_free(raw);
#else
	::std::free(raw);
#endif
}

} // namespace details::scheduler_os

/**
 * @brief Cross-platform hardware cache & NUMA allocator device satisfying `numa_allocator_device`.
 */
struct native_numa_allocator
{
	inline constexpr native_numa_allocator() noexcept = default;
};

inline cache_numa_topology_info cache_numa_topology_define(native_numa_allocator const &) noexcept
{
	return details::scheduler_os::cached_hardware_topology();
}

inline ::std::size_t numa_node_count_define(native_numa_allocator &) noexcept
{
	return details::scheduler_os::cached_hardware_topology().numa_nodes;
}

inline ::std::size_t numa_current_node_define(native_numa_allocator &) noexcept
{
	return details::scheduler_os::current_numa_node_os();
}

inline void *numa_allocate_define(native_numa_allocator &, ::std::size_t node, ::std::size_t bytes, ::std::size_t align) noexcept
{
	return details::scheduler_os::aligned_numa_alloc(node, bytes, align);
}

inline void numa_deallocate_define(native_numa_allocator &, void *ptr, ::std::size_t bytes, ::std::size_t align) noexcept
{
	details::scheduler_os::aligned_numa_free(ptr, bytes, align);
}

inline bool numa_bind_memory_define(native_numa_allocator &, void *ptr, ::std::size_t bytes, ::std::size_t node) noexcept
{
	return details::scheduler_os::bind_vma_to_numa_node(ptr, bytes, node);
}

/**
 * @brief RAII cache-line / 2 MiB-THP aligned NUMA buffer satisfying `random_output_arena` & `random_input_view`.
 */
class cache_aligned_numa_buffer
{
	::std::byte *ptr{};
	::std::size_t len{};
	::std::size_t alignment{128u};

public:
	inline constexpr cache_aligned_numa_buffer() noexcept = default;

	inline explicit cache_aligned_numa_buffer(::std::size_t bytes, ::std::size_t node = 0u, ::std::size_t align = 128u)
		: len(bytes), alignment(align < 64u ? 64u : align)
	{
		if (bytes != 0u)
		{
			ptr = static_cast<::std::byte *>(details::scheduler_os::aligned_numa_alloc(node, bytes, alignment));
			if (ptr == nullptr) [[unlikely]]
			{
				::fast_io::fast_terminate();
			}
		}
	}

	inline cache_aligned_numa_buffer(cache_aligned_numa_buffer const &)
		FAST_IO_DELETED_REASON("cache_aligned_numa_buffer owns unique NUMA memory; move or slice via subview instead");
	inline cache_aligned_numa_buffer &operator=(cache_aligned_numa_buffer const &)
		FAST_IO_DELETED_REASON("cache_aligned_numa_buffer owns unique NUMA memory; move or slice via subview instead");

	inline constexpr cache_aligned_numa_buffer(cache_aligned_numa_buffer &&other) noexcept
		: ptr(other.ptr), len(other.len), alignment(other.alignment)
	{
		other.ptr = nullptr;
		other.len = 0u;
	}

	inline cache_aligned_numa_buffer &operator=(cache_aligned_numa_buffer &&other) noexcept
	{
		if (__builtin_addressof(other) == this) [[unlikely]]
		{
			return *this;
		}
		details::scheduler_os::aligned_numa_free(ptr, len, alignment);
		ptr = other.ptr;
		len = other.len;
		alignment = other.alignment;
		other.ptr = nullptr;
		other.len = 0u;
		return *this;
	}

	inline void resize_uninitialized(::std::size_t new_bytes, ::std::size_t node = 0u)
	{
		if (new_bytes <= len)
		{
			return;
		}
		details::scheduler_os::aligned_numa_free(ptr, len, alignment);
		ptr = static_cast<::std::byte *>(details::scheduler_os::aligned_numa_alloc(node, new_bytes, alignment));
		if (ptr == nullptr) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		len = new_bytes;
	}

	[[nodiscard]] inline constexpr ::std::byte *data() const noexcept
	{
		return ptr;
	}
	[[nodiscard]] inline constexpr ::std::size_t size() const noexcept
	{
		return len;
	}
	[[nodiscard]] inline constexpr bool empty() const noexcept
	{
		return len == 0u;
	}
	[[nodiscard]] inline constexpr ::std::byte &operator[](::std::size_t idx) const noexcept
	{
		if (idx >= len) [[unlikely]]
		{
			::fast_io::fast_terminate();
		}
		return ptr[idx];
	}
#if (__cplusplus >= 202302L) && defined(__cpp_multidimensional_subscript) && __cpp_multidimensional_subscript >= 202110L
	[[nodiscard]] inline constexpr random_arena_view operator[](::std::size_t off, ::std::size_t cnt) const noexcept
	{
		return subview(off, cnt);
	}
#endif
	[[nodiscard]] inline constexpr random_arena_view subview(::std::size_t off, ::std::size_t cnt) const noexcept
	{
		return random_arena_view{ptr, len}.subview(off, cnt);
	}

	inline ~cache_aligned_numa_buffer()
	{
		details::scheduler_os::aligned_numa_free(ptr, len, alignment);
	}
};

namespace details::scheduler_os
{

/**
 * @brief Persistent reusable NUMA-aligned slab cache indexed by tile slot `[0, 128)`.
 * @details Eliminates repeated `mmap`/`munmap` syscalls and cross-CPU TLB shootdown IPIs across
 *          multi-threaded formatting and transcoding passes (up to 8 MiB retained per slot).
 */
struct persistent_slab_pool
{
	static inline constexpr ::std::size_t max_cached_slots{128u};
	static inline constexpr ::std::size_t max_retained_per_slot{8u * 1024u * 1024u};
	::std::atomic<bool> in_use{false};
	cache_aligned_numa_buffer slots[max_cached_slots]{};

	[[nodiscard]] inline ::std::byte *acquire_slot_buffer(
		bool owns_pool, ::std::size_t slot_idx, ::std::size_t needed_bytes, ::std::size_t numa_node,
		cache_aligned_numa_buffer &overflow_fallback)
	{
		if (owns_pool && slot_idx < max_cached_slots && needed_bytes <= max_retained_per_slot)
		{
			::std::size_t const cur{slots[slot_idx].size()};
			if (cur < needed_bytes)
			{
				::std::size_t grow{cur == 0u ? 262144u : cur * 2u};
				while (grow < needed_bytes)
				{
					grow *= 2u;
				}
				if (grow > max_retained_per_slot)
				{
					grow = needed_bytes;
				}
				slots[slot_idx].resize_uninitialized(grow, numa_node);
			}
			return slots[slot_idx].data();
		}
		overflow_fallback.resize_uninitialized(needed_bytes, numa_node);
		return overflow_fallback.data();
	}
};

inline persistent_slab_pool &global_persistent_slab_pool() noexcept
{
	static persistent_slab_pool pool{};
	return pool;
}

struct persistent_slab_lease
{
	persistent_slab_pool &pool;
	bool owned{};
	inline explicit persistent_slab_lease(persistent_slab_pool &p) noexcept
		: pool(p), owned(!p.in_use.exchange(true, ::std::memory_order_acquire))
	{
	}
	inline persistent_slab_lease(persistent_slab_lease const &) = delete;
	inline persistent_slab_lease &operator=(persistent_slab_lease const &) = delete;
	inline ~persistent_slab_lease()
	{
		if (owned)
		{
			pool.in_use.store(false, ::std::memory_order_release);
		}
	}
};

} // namespace details::scheduler_os

inline constexpr ::std::byte *random_output_data_define(cache_aligned_numa_buffer const &b) noexcept
{
	return b.data();
}

inline constexpr ::std::size_t random_output_size_define(cache_aligned_numa_buffer const &b) noexcept
{
	return b.size();
}

inline constexpr ::std::byte const *random_input_data_define(cache_aligned_numa_buffer const &b) noexcept
{
	return b.data();
}

inline constexpr ::std::size_t random_input_size_define(cache_aligned_numa_buffer const &b) noexcept
{
	return b.size();
}

} // namespace fast_io
