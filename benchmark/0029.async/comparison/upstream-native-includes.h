/** @file
 * @brief Exercises the unmodified trcrsired/fast_io Linux coroutine API on the common file-copy workload.
 * @details Build with the upstream include path alone and a Herbceptions-enabled compiler.
 */
#include <fast_io_freestanding.h>
#include <fast_io_dsal/impl/misc/push_warnings.h>
#include <fast_io_dsal/impl/misc/push_macros.h>
#include <fast_io_hosted/api_encoding_converter/impl.h>
#include <fast_io_hosted/mmap.h>
#include <fast_io_hosted/mmap/impl.h>
#include <ctime>
#include <fast_io_unit/timespec.h>
#include <fast_io_hosted/posix_status.h>
#include <fast_io_dsal/impl/common.h>
#include <fast_io_dsal/impl/tuple.h>
#include <fast_io_dsal/impl/string_view.h>
#include <fast_io_dsal/impl/cstring_view.h>
#include <fast_io_dsal/impl/string.h>
#include <fast_io_dsal/impl/vector.h>
#include <fast_io_hosted/platforms/native_base.h>
#include <fast_io_dsal/impl/misc/pop_macros.h>
#include <fast_io_dsal/impl/misc/pop_warnings.h>
