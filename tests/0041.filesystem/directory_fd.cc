#include <fast_io.h>
#include <fast_io_device.h>

#if !defined(_WIN32) || defined(__CYGWIN__)
::std::size_t entries(::fast_io::posix_file const &directory)
{
	::std::size_t n{};
	for (auto entry : ::fast_io::current(::fast_io::at(directory)))
	{
		if (!::fast_io::is_dot(entry))
		{
			++n;
		}
	}
	return n;
}
int main()
{
	::fast_io::posix_file directory(".", ::fast_io::open_mode::in | ::fast_io::open_mode::directory);
	auto const n{entries(directory)};
	::std::size_t recursive_count{};
	for (auto entry : ::fast_io::recursive(::fast_io::at(directory)))
	{
		if (!::fast_io::is_dot(entry))
		{
			++recursive_count;
		}
	}
	if (recursive_count < n)
	{
		return 6;
	}
	if (entries(directory) != n)
	{
		return 1; // generator destruction must not close the original fd
	}
	{
		auto generator{::fast_io::recursive(::fast_io::at(directory))};
		for (auto entry : generator)
		{
			(void)entry;
			break; // exercise cleanup before exhaustion as well
		}
	}
	if (entries(directory) != n)
	{
		return 2;
	}
	{
		::fast_io::posix_directory_file original{::fast_io::posix_file(".", ::fast_io::open_mode::in | ::fast_io::open_mode::directory)};
		{
			::fast_io::posix_directory_file copy;
			copy = original; // this path also needs the WASI directory-specific duplication
			if (copy.native_handle() == original.native_handle())
			{
				return 3;
			}
		}
		auto const fd{::fast_io::details::dirp_to_fd(original.native_handle())};
		::fast_io::posix_file reopened{::fast_io::posix_at_entry{fd}, ".", ::fast_io::open_mode::in | ::fast_io::open_mode::directory};
		if (entries(reopened) != n)
		{
			return 4;
		}
	}
	return entries(directory) == n ? 0 : 5;
}
#else
int main()
{}
#endif
