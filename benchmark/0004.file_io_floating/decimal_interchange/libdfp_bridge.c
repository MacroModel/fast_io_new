#define __STDC_WANT_DEC_FP__ 1
#define __STDC_WANT_IEC_60559_DFP_EXT__ 1
#include <stdlib.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

struct words
{
    uint64_t low;
    uint64_t high;
};

#define DEFINE(width, decimal_type) \
struct words libdfp_parse##width(const char *input, char **end) \
{ \
    decimal_type result = strtod##width(input, end); \
    struct words bits = {0, 0}; \
    memcpy(&bits, &result, sizeof(result)); \
    return bits; \
} \
int libdfp_print##width(char *output, size_t capacity, const char *format, struct words bits) \
{ \
    decimal_type value; \
    memcpy(&value, &bits, sizeof(value)); \
    return strfromd##width(output, capacity, format, value); \
}

DEFINE(32, _Decimal32)
DEFINE(64, _Decimal64)
DEFINE(128, _Decimal128)
