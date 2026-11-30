/** @file @brief Makes selected optional syscalls report ENOSYS for a benchmark child on current Linux. */
#include <errno.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <unistd.h>

#define UNAVAILABLE(number) BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, number, 0, 1), \
							BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | ENOSYS)

/** @brief Installs the selected ENOSYS policy in the calling thread before it creates any workers. */
static int install_filter(char const *mode)
{
	struct sock_filter code[] = {
		BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
		UNAVAILABLE(__NR_io_uring_setup),
		UNAVAILABLE(__NR_eventfd2), UNAVAILABLE(__NR_epoll_create1), UNAVAILABLE(__NR_pipe2),
		UNAVAILABLE(__NR_copy_file_range), UNAVAILABLE(__NR_sendfile), UNAVAILABLE(__NR_statx),
		UNAVAILABLE(__NR_preadv), UNAVAILABLE(__NR_pwritev),
		BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
#ifdef __NR_epoll_create
		UNAVAILABLE(__NR_epoll_create),
#endif
#ifdef __NR_poll
		UNAVAILABLE(__NR_poll),
#endif
#ifdef __NR_ppoll
		UNAVAILABLE(__NR_ppoll),
#endif
		BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW)};
	unsigned short n = sizeof(code) / sizeof(*code);
	if (!strcmp(mode, "ring"))
	{
		// Only ring creation is unavailable. Filesystem offload remains an independent kernel capability.
		code[3] = code[n - 1];
		n = 4;
	}
	else if (!strcmp(mode, "epoll-wait"))
	{
		// Keep registration available while the issuer discovers that neither wait ABI is usable.
		unsigned short last = 3;
#ifdef __NR_epoll_wait
		code[last].k = __NR_epoll_wait;
		last += 2;
#endif
#ifdef __NR_epoll_pwait
		code[last].k = __NR_epoll_pwait;
		last += 2;
#endif
		code[last] = code[n - 1];
		n = last + 1;
	}
	else if (!strcmp(mode, "file-copy") || !strcmp(mode, "raw-splice") || !strcmp(mode, "metadata") ||
			 !strcmp(mode, "pipe-fill") || !strcmp(mode, "filesystem"))
	{
		// Keep the ring live while rejecting its independent filesystem or metadata optimization.
		code[1].k = !strcmp(mode, "file-copy") ? __NR_copy_file_range :
					!strcmp(mode, "raw-splice") ? __NR_splice :
					!strcmp(mode, "pipe-fill") ? __NR_sendfile :
					!strcmp(mode, "filesystem") ? __NR_fstatfs : __NR_fstat;
		code[3] = code[n - 1];
		n = 4;
	}
	else if (!strcmp(mode, "select"))
	{
		// Continue past the ordinary legacy filter to exercise old-kernel descriptor bitmaps.
		for (unsigned i = 0; i + 1u < n; ++i)
		{
			if (code[i].code == (BPF_RET | BPF_K) && code[i].k == SECCOMP_RET_ALLOW)
			{
				code[i] = (struct sock_filter)BPF_STMT(BPF_JMP | BPF_JA, 0);
				break;
			}
		}
	}
	else if (strcmp(mode, "legacy"))
	{
		return 2;
	}
	struct sock_fprog program = {n, code};
	if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) || prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &program))
	{
		perror("seccomp");
		return 1;
	}
	return 0;
}

#ifdef FAST_IO_BENCH_LATE_FILTER
/** @brief Installs a filter after the dynamic loader has opened and inspected its own libraries. */
__attribute__((constructor)) static void install_after_loading(void)
{
	char const *mode = getenv("FAST_IO_BENCH_FILTER");
	if (mode && install_filter(mode))
	{
		_exit(2);
	}
}
#else
/** @brief Runs the same binary with old-kernel return values and no ptrace timing distortion. */
int main(int argc, char **argv)
{
	if (argc < 3)
	{
		return 2;
	}
	int result = install_filter(argv[1]);
	if (result)
	{
		return result;
	}
	execvp(argv[2], argv + 2);
	perror("execvp");
	return 1;
}
#endif
