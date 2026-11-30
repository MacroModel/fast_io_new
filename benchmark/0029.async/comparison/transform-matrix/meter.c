/** @file @brief Exposes the identical Linux PMU window to the Python runtime through ctypes. */
#include "meter.h"
int transform_meter_open(void) { return matrix_meter(); }
struct matrix_measurement transform_meter_begin(int fd) { return matrix_begin(fd); }
uint64_t transform_meter_end(int fd, struct matrix_measurement *sample) { return matrix_end(fd, sample); }
