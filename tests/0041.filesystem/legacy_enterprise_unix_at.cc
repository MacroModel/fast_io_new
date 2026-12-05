#include <fast_io.h>
#include <fast_io_device.h>

#if !defined(_WIN32) || defined(__CYGWIN__)
#include <cstring>
#include <unistd.h>

int main()
{
	char root_tmpl[]{"/tmp/fio_leg_at_XXXXXX"};
	char *root_path{::mkdtemp(root_tmpl)};
	if (root_path == nullptr)
	{
		return 1;
	}
	char other_tmpl[]{"/tmp/fio_leg_cwd_XXXXXX"};
	char *other_cwd{::mkdtemp(other_tmpl)};
	if (other_cwd == nullptr)
	{
		return 2;
	}
	char orig_cwd[4096]{};
	if (::getcwd(orig_cwd, sizeof(orig_cwd)) == nullptr)
	{
		return 3;
	}

	{
		::fast_io::posix_file root_dir(
			::fast_io::mnp::os_c_str(root_path),
			::fast_io::open_mode::in | ::fast_io::open_mode::directory);
		::fast_io::posix_file dup_root(root_dir);
		root_dir.close();

		if (::chdir(other_cwd) != 0)
		{
			return 4;
		}
		::fast_io::native_mkdirat(at(dup_root), "alpha", ::fast_io::perms::owner_all);
		::fast_io::posix_file alpha_dir(
			at(dup_root), "alpha", ::fast_io::open_mode::in | ::fast_io::open_mode::directory);
		::fast_io::native_mkdirat(at(alpha_dir), "beta", ::fast_io::perms::owner_all);

		{
			::fast_io::posix_file f1(
				at(alpha_dir), "beta/record.txt",
				::fast_io::open_mode::out | ::fast_io::open_mode::in | ::fast_io::open_mode::creat | ::fast_io::open_mode::trunc);
			::fast_io::io::print(f1, "OK_RECORD\n");
		}

		::std::size_t rec_dirs{};
		::std::size_t rec_files{};
		auto rg{recursive(at(dup_root))};
		for (auto it{begin(rg)}; it != end(rg); ++it)
		{
			auto const ft{type(*it)};
			if (ft == ::fast_io::file_type::directory)
			{
				++rec_dirs;
			}
			else if (ft == ::fast_io::file_type::regular)
			{
				++rec_files;
			}
		}
		if (rec_dirs != 2u || rec_files != 1u)
		{
			return 5;
		}

		::fast_io::native_unlinkat(at(alpha_dir), "beta/record.txt");
		::fast_io::native_unlinkat(at(alpha_dir), "beta", ::fast_io::posix_at_flags::removedir);
		alpha_dir.close();
		::fast_io::native_unlinkat(at(dup_root), "alpha", ::fast_io::posix_at_flags::removedir);
	}

	if (::chdir(orig_cwd) != 0 || ::rmdir(root_path) != 0 || ::rmdir(other_cwd) != 0)
	{
		return 6;
	}
	return 0;
}
#else
int main()
{}
#endif
