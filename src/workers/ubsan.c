#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef uintptr_t uptr;
typedef __int128 sbig;
typedef unsigned __int128 ubig;

enum { INTEGER = 0, FLOAT = 1, REPORTED = 0xffffffffu };

typedef struct {
  const char *file;
  uint32_t line;
  uint32_t column;
} Location;

typedef struct {
  uint16_t kind;
  uint16_t info;
  char name[];
} Type;

typedef struct {
  Location loc;
  const Type *type;
} TypedData;

typedef struct {
  Location loc;
  const Type *type;
  uint8_t log_alignment;
  uint8_t check;
} MismatchData;

typedef struct {
  Location loc;
  const Type *lhs;
  const Type *rhs;
} PairData;

typedef struct {
  Location loc;
} PlainData;

typedef struct {
  Location loc;
  uint8_t kind;
} BuiltinData;

typedef struct {
  Location loc;
  const Type *from;
  const Type *to;
  uint8_t kind;
} ConversionData;

typedef struct {
  Location loc;
  Location attr;
  int arg;
} NonNullArgData;

typedef struct {
  Location attr;
} NonNullReturnData;

typedef struct {
  Location loc;
  Location assumption;
  const Type *type;
} AssumptionData;

static const char *const CHECKS[] = {
  "load of", "store to", "reference binding to", "member access within", "member call on", "constructor call on",
  "downcast of", "downcast of", "upcast of", "cast to virtual base of", "_Nonnull binding to", "dynamic operation on",
};

static char text[1024];
static size_t length;

static void say(const char *format, ...) {
  if (length >= sizeof text) return;
  va_list args;
  va_start(args, format);
  int n = vsnprintf(text + length, sizeof text - length, format, args);
  va_end(args);
  if (n > 0) length += (size_t)n;
  if (length > sizeof text) length = sizeof text;
}

static void emit(void) {
  size_t done = 0;
  while (done < length) {
    ssize_t n = write(2, text + done, length - done);
    if (n <= 0) break;
    done += (size_t)n;
  }
  length = 0;
}

static _Noreturn void die(void) { _Exit(1); }

static int begin(Location *loc) {
  if (loc->column == REPORTED) return 0;
  uint32_t column = loc->column;
  loc->column = REPORTED;
  fflush(stdout);
  if (!loc->file) say("<unknown>: runtime error: ");
  else if (column) say("%s:%u:%u: runtime error: ", loc->file, (unsigned)loc->line, (unsigned)column);
  else say("%s:%u: runtime error: ", loc->file, (unsigned)loc->line);
  return 1;
}

static void end(void) {
  say("\n");
  emit();
}

static unsigned width(const Type *t) { return t->kind == INTEGER ? 1u << (t->info >> 1) : t->info; }

static int is_signed(const Type *t) { return t->kind == INTEGER && (t->info & 1); }

static sbig signed_value(const Type *t, uptr v) {
  unsigned bits = width(t);
  if (bits <= 32) return (sbig)((int32_t)((uint32_t)v << (32 - bits)) >> (32 - bits));
  if (bits == 64) return *(const int64_t *)v;
  return *(const sbig *)v;
}

static ubig unsigned_value(const Type *t, uptr v) {
  unsigned bits = width(t);
  if (bits < 32) return (uint32_t)v & ((1u << bits) - 1);
  if (bits == 32) return (uint32_t)v;
  if (bits == 64) return *(const uint64_t *)v;
  return *(const ubig *)v;
}

static long double float_value(const Type *t, uptr v) {
  if (t->info == 32) {
    float f;
    uint32_t bits = (uint32_t)v;
    memcpy(&f, &bits, sizeof f);
    return f;
  }
  if (t->info == 64) return *(const double *)v;
  return *(const long double *)v;
}

static int negative(const Type *t, uptr v) { return is_signed(t) && signed_value(t, v) < 0; }

static void put_hex(ubig u) { say("0x%016llx%016llx", (unsigned long long)(u >> 64), (unsigned long long)u); }

static void put_value(const Type *t, uptr v) {
  if (t->kind == FLOAT && (t->info == 32 || t->info == 64 || t->info == 128)) {
    say("%Lg", float_value(t, v));
  } else if (t->kind != INTEGER) {
    say("<unknown>");
  } else if (is_signed(t)) {
    sbig s = signed_value(t, v);
    if (s >= INT64_MIN && s <= INT64_MAX) say("%lld", (long long)s);
    else put_hex((ubig)s);
  } else {
    ubig u = unsigned_value(t, v);
    if (u <= UINT64_MAX) say("%llu", (unsigned long long)u);
    else put_hex(u);
  }
}

static void put_pointer(uptr p) { say("0x%08lx", (unsigned long)p); }

static void type_mismatch(MismatchData *d, uptr pointer) {
  uptr alignment = (uptr)1 << d->log_alignment;
  if (!begin(&d->loc)) return;
  const char *check = d->check < sizeof CHECKS / sizeof *CHECKS ? CHECKS[d->check] : "access of";
  if (!pointer) {
    say("%s null pointer of type %s", check, d->type->name);
  } else if (d->log_alignment && (pointer & (alignment - 1))) {
    say("%s misaligned address ", check);
    put_pointer(pointer);
    say(" for type %s, which requires %lu byte alignment", d->type->name, (unsigned long)alignment);
  } else {
    say("%s address ", check);
    put_pointer(pointer);
    say(" with insufficient space for an object of type %s", d->type->name);
  }
  end();
}

static void overflow(TypedData *d, uptr lhs, const char *op, uptr rhs) {
  if (!begin(&d->loc)) return;
  say("%s integer overflow: ", is_signed(d->type) ? "signed" : "unsigned");
  put_value(d->type, lhs);
  say(" %s ", op);
  put_value(d->type, rhs);
  say(" cannot be represented in type %s", d->type->name);
  end();
}

static void add_overflow(TypedData *d, uptr lhs, uptr rhs) { overflow(d, lhs, "+", rhs); }
static void sub_overflow(TypedData *d, uptr lhs, uptr rhs) { overflow(d, lhs, "-", rhs); }
static void mul_overflow(TypedData *d, uptr lhs, uptr rhs) { overflow(d, lhs, "*", rhs); }

static void negate_overflow(TypedData *d, uptr value) {
  if (!begin(&d->loc)) return;
  say("negation of ");
  put_value(d->type, value);
  say(" cannot be represented in type %s", d->type->name);
  if (is_signed(d->type)) say("; cast to an unsigned type to negate this value to itself");
  end();
}

static void divrem_overflow(TypedData *d, uptr lhs, uptr rhs) {
  if (!begin(&d->loc)) return;
  if (d->type->kind == INTEGER && is_signed(d->type) && signed_value(d->type, rhs) == -1) {
    say("division of ");
    put_value(d->type, lhs);
    say(" by -1 cannot be represented in type %s", d->type->name);
  } else {
    say("division by zero");
  }
  end();
}

static void shift_out_of_bounds(PairData *d, uptr lhs, uptr rhs) {
  if (!begin(&d->loc)) return;
  if (negative(d->rhs, rhs)) {
    say("shift exponent ");
    put_value(d->rhs, rhs);
    say(" is negative");
  } else if (unsigned_value(d->rhs, rhs) >= width(d->lhs)) {
    say("shift exponent ");
    put_value(d->rhs, rhs);
    say(" is too large for %u-bit type %s", width(d->lhs), d->lhs->name);
  } else if (negative(d->lhs, lhs)) {
    say("left shift of negative value ");
    put_value(d->lhs, lhs);
  } else {
    say("left shift of ");
    put_value(d->lhs, lhs);
    say(" by ");
    put_value(d->rhs, rhs);
    say(" places cannot be represented in type %s", d->lhs->name);
  }
  end();
}

static void out_of_bounds(PairData *d, uptr index) {
  if (!begin(&d->loc)) return;
  say("index ");
  put_value(d->rhs, index);
  say(" out of bounds for type %s", d->lhs->name);
  end();
}

static void vla_bound_not_positive(TypedData *d, uptr bound) {
  if (!begin(&d->loc)) return;
  say("variable length array bound evaluates to non-positive value ");
  put_value(d->type, bound);
  end();
}

static void float_cast_overflow(PairData *d, uptr from) {
  if (!begin(&d->loc)) return;
  put_value(d->lhs, from);
  say(" is outside the range of representable values of type %s", d->rhs->name);
  end();
}

static void load_invalid_value(TypedData *d, uptr value) {
  if (!begin(&d->loc)) return;
  say("load of value ");
  put_value(d->type, value);
  say(", which is not a valid value for type %s", d->type->name);
  end();
}

static void invalid_builtin(BuiltinData *d) {
  if (!begin(&d->loc)) return;
  if (d->kind == 0) say("passing zero to __builtin_ctz(), which is not a valid argument");
  else if (d->kind == 1) say("passing zero to __builtin_clz(), which is not a valid argument");
  else say("assumption is violated during execution");
  end();
}

static void implicit_conversion(ConversionData *d, uptr from, uptr to) {
  if (!begin(&d->loc)) return;
  say("implicit conversion from type %s of value ", d->from->name);
  put_value(d->from, from);
  say(" (%u-bit, %ssigned) to type %s changed the value to ", width(d->from), is_signed(d->from) ? "" : "un", d->to->name);
  put_value(d->to, to);
  say(" (%u-bit, %ssigned)", width(d->to), is_signed(d->to) ? "" : "un");
  end();
}

static void pointer_overflow(PlainData *d, uptr base, uptr result) {
  if (!begin(&d->loc)) return;
  if (!base && !result) {
    say("applying zero offset to null pointer");
  } else if (!base) {
    say("applying non-zero offset ");
    put_pointer(result);
    say(" to null pointer");
  } else if (!result) {
    say("applying non-zero offset to non-null pointer ");
    put_pointer(base);
    say(" produced null pointer");
  } else {
    if (((intptr_t)base >= 0) != ((intptr_t)result >= 0)) say("pointer index expression with base ");
    else if (base > result) say("addition of unsigned offset to ");
    else say("subtraction of unsigned offset from ");
    put_pointer(base);
    say(" overflowed to ");
    put_pointer(result);
  }
  end();
}

static void nonnull_arg(NonNullArgData *d) {
  if (!begin(&d->loc)) return;
  say("null pointer passed as argument %d, which is declared to never be null", d->arg);
  end();
}

static void nonnull_return(NonNullReturnData *d, Location *loc) {
  (void)d;
  if (!begin(loc)) return;
  say("null pointer returned from function declared to never return null");
  end();
}

static void alignment_assumption(AssumptionData *d, uptr pointer, uptr alignment, uptr offset) {
  (void)pointer;
  if (!begin(&d->loc)) return;
  if (offset) say("assumption of %lu byte alignment (with offset of %lu byte) for pointer of type %s failed", (unsigned long)alignment, (unsigned long)offset, d->type->name);
  else say("assumption of %lu byte alignment for pointer of type %s failed", (unsigned long)alignment, d->type->name);
  end();
}

#define HANDLER(name, params, args) \
  void __ubsan_handle_##name params { name args; } \
  _Noreturn void __ubsan_handle_##name##_abort params { name args; die(); }

HANDLER(add_overflow, (TypedData *d, uptr a, uptr b), (d, a, b))
HANDLER(sub_overflow, (TypedData *d, uptr a, uptr b), (d, a, b))
HANDLER(mul_overflow, (TypedData *d, uptr a, uptr b), (d, a, b))
HANDLER(negate_overflow, (TypedData *d, uptr a), (d, a))
HANDLER(divrem_overflow, (TypedData *d, uptr a, uptr b), (d, a, b))
HANDLER(shift_out_of_bounds, (PairData *d, uptr a, uptr b), (d, a, b))
HANDLER(out_of_bounds, (PairData *d, uptr i), (d, i))
HANDLER(vla_bound_not_positive, (TypedData *d, uptr b), (d, b))
HANDLER(float_cast_overflow, (PairData *d, uptr f), (d, f))
HANDLER(load_invalid_value, (TypedData *d, uptr v), (d, v))
HANDLER(invalid_builtin, (BuiltinData *d), (d))
HANDLER(implicit_conversion, (ConversionData *d, uptr a, uptr b), (d, a, b))
HANDLER(pointer_overflow, (PlainData *d, uptr a, uptr b), (d, a, b))
HANDLER(nonnull_arg, (NonNullArgData *d), (d))
HANDLER(alignment_assumption, (AssumptionData *d, uptr p, uptr a, uptr o), (d, p, a, o))

void __ubsan_handle_type_mismatch_v1(MismatchData *d, uptr p) { type_mismatch(d, p); }
_Noreturn void __ubsan_handle_type_mismatch_v1_abort(MismatchData *d, uptr p) { type_mismatch(d, p); die(); }
void __ubsan_handle_nullability_arg(NonNullArgData *d) { nonnull_arg(d); }
_Noreturn void __ubsan_handle_nullability_arg_abort(NonNullArgData *d) { nonnull_arg(d); die(); }
void __ubsan_handle_nonnull_return_v1(NonNullReturnData *d, Location *l) { nonnull_return(d, l); }
_Noreturn void __ubsan_handle_nonnull_return_v1_abort(NonNullReturnData *d, Location *l) { nonnull_return(d, l); die(); }
void __ubsan_handle_nullability_return_v1(NonNullReturnData *d, Location *l) { nonnull_return(d, l); }
_Noreturn void __ubsan_handle_nullability_return_v1_abort(NonNullReturnData *d, Location *l) { nonnull_return(d, l); die(); }

_Noreturn void __ubsan_handle_builtin_unreachable(PlainData *d) {
  if (begin(&d->loc)) {
    say("execution reached an unreachable program point");
    end();
  }
  die();
}

_Noreturn void __ubsan_handle_missing_return(PlainData *d) {
  if (begin(&d->loc)) {
    say("execution reached the end of a value-returning function without returning a value");
    end();
  }
  die();
}
