#pragma once

/*
 * Explicit Intel oneTBB driver entry point for `fast_io::io` & `fast_io::parallel`.
 * Note: `<fast_io.h>` already auto-detects oneTBB via `#__has_include(<oneapi/tbb/parallel_for.h>)`
 * (and `<tbb/parallel_for.h>`), exposing `::fast_io::parallel::tbb_parallel` and
 * `::tbb::fast_io_tbb_parallel_enter` automatically with zero link overhead when unused.
 */

#include "../fast_io_hosted.h"
