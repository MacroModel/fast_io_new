#include <fast_io_format/format.h>

int main()
{
	(void)::fast_io::fmt::concat_std<"{}{1}">(1, 2);
}
