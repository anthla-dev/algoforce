#include <errno.h>
#include <stdarg.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef uintptr_t uptr;

void *__real_malloc(size_t size);
void __real_free(void *ptr);

extern char __global_base;

__attribute__((import_module("skeletal"), import_name("backtrace"))) void skeletal_backtrace(void);

enum {
  HEAP_LEFT = 0xfa,
  HEAP_RIGHT = 0xfb,
  HEAP_FREED = 0xfd,
  LOW_MEMORY = 0xfe,
  STACK_LEFT = 0xf1,
  STACK_MID = 0xf2,
  STACK_RIGHT = 0xf3,
  STACK_AFTER_RETURN = 0xf5,
  STACK_SCOPE = 0xf8,
  GLOBAL_REDZONE = 0xf9,
  ALLOCA_LEFT = 0xca,
  ALLOCA_RIGHT = 0xcb,
  CONTAINER = 0xfc,
};

enum { LIVE = 0x4c495645u, DEAD = 0x44454144u };
enum { LEFT_REDZONE = 32, ALLOCA_REDZONE = 32, FRAME_MAGIC = 0x41b58ab3 };

#define QUARANTINE_BYTES ((size_t)32 << 20)

typedef struct {
  uint32_t magic;
  uint32_t size;
  uint32_t raw;
  uint32_t next;
} Chunk;

typedef struct {
  uptr beg;
  uptr size;
  uptr size_with_redzone;
  const char *name;
  const char *module_name;
  uptr has_dynamic_init;
  uptr location;
  uptr odr_indicator;
} Global;

static Chunk *quarantine_head;
static Chunk *quarantine_tail;
static size_t quarantine_bytes;
static Global *globals[64];
static uptr global_counts[64];
static int global_lists;

static inline volatile signed char *shadow(uptr a) { return (volatile signed char *)(a >> 3); }

static inline uptr round_up(uptr x, uptr to) { return (x + to - 1) & ~(to - 1); }

static void fill_shadow(uptr beg, uptr end, unsigned char value) {
  for (uptr a = beg; a < end; a += 8) *shadow(a) = (signed char)value;
}

static void mark_addressable(uptr beg, uptr size) {
  uptr full = beg + (size & ~(uptr)7);
  fill_shadow(beg, full, 0);
  if (size & 7) *shadow(full) = (signed char)(size & 7);
}

static int poisoned(uptr a) {
  signed char v = *shadow(a);
  return v != 0 && (signed char)((a & 7) + 1) > v;
}

static uptr first_bad(uptr a, uptr size) {
  for (uptr i = 0; i < size; i++) if (poisoned(a + i)) return a + i;
  return 0;
}

static char report_text[8192];
static size_t report_length;

static void say(const char *format, ...) {
  if (report_length >= sizeof report_text) return;
  va_list args;
  va_start(args, format);
  int n = vsnprintf(report_text + report_length, sizeof report_text - report_length, format, args);
  va_end(args);
  if (n > 0) report_length += (size_t)n;
  if (report_length > sizeof report_text) report_length = sizeof report_text;
}

static void emit(void) {
  size_t done = 0;
  while (done < report_length) {
    ssize_t n = write(2, report_text + done, report_length - done);
    if (n <= 0) break;
    done += (size_t)n;
  }
  report_length = 0;
}

static void begin(const char *kind, uptr a) {
  fflush(stdout);
  say("=================================================================\n");
  say("==1==ERROR: AddressSanitizer: %s on address 0x%08lx\n", kind, (unsigned long)a);
}

static void trace(void) {
  emit();
  skeletal_backtrace();
  say("\n");
}

static _Noreturn void finish(const char *summary) {
  say("SUMMARY: AddressSanitizer: %s\n==1==ABORTING\n", summary);
  emit();
  _Exit(1);
}

static Chunk *chunk_at(uptr user) {
  if (user < (uptr)&__global_base + LEFT_REDZONE) return NULL;
  Chunk *c = (Chunk *)(user - sizeof(Chunk));
  if ((unsigned char)*shadow((uptr)c) != HEAP_LEFT) return NULL;
  if (c->magic != LIVE && c->magic != DEAD) return NULL;
  return c;
}

static Chunk *chunk_near(uptr a, uptr *user) {
  uptr g = a & ~(uptr)7;
  uptr low = (uptr)&__global_base;
  if ((unsigned char)*shadow(g) == HEAP_LEFT) {
    uptr limit = g + 4096;
    while (g < limit && (unsigned char)*shadow(g) == HEAP_LEFT) g += 8;
    *user = g;
    return chunk_at(g);
  }
  while (g > low && (unsigned char)*shadow(g - 8) != HEAP_LEFT) g -= 8;
  *user = g;
  return chunk_at(g);
}

static void describe_heap(uptr a) {
  uptr user;
  Chunk *c = chunk_near(a, &user);
  if (!c) return;
  uptr end = user + c->size;
  if (a < user) say("0x%08lx is located %lu bytes before %u-byte region [0x%08lx,0x%08lx)\n", (unsigned long)a, (unsigned long)(user - a), c->size, (unsigned long)user, (unsigned long)end);
  else if (a >= end) say("0x%08lx is located %lu bytes after %u-byte region [0x%08lx,0x%08lx)\n", (unsigned long)a, (unsigned long)(a - end), c->size, (unsigned long)user, (unsigned long)end);
  else say("0x%08lx is located %lu bytes inside of %u-byte region [0x%08lx,0x%08lx)\n", (unsigned long)a, (unsigned long)(a - user), c->size, (unsigned long)user, (unsigned long)end);
  if (c->magic == DEAD) say("The region was freed earlier, by free, delete, or a container letting go of it.\n");
}

static int read_number(const char **p, unsigned long *out) {
  const char *s = *p;
  while (*s == ' ') s++;
  if (*s < '0' || *s > '9') return 0;
  unsigned long n = 0;
  while (*s >= '0' && *s <= '9') n = n * 10 + (unsigned long)(*s++ - '0');
  *p = s;
  *out = n;
  return 1;
}

static void describe_stack(uptr a) {
  uptr low = (uptr)&__global_base;
  uptr frame = a & ~(uptr)7;
  for (uptr steps = 0; frame > low && steps < (1u << 20); frame -= 8, steps++) {
    if ((unsigned char)*shadow(frame) == STACK_LEFT && *(uint32_t *)frame == FRAME_MAGIC) break;
  }
  if (frame <= low || *(uint32_t *)frame != FRAME_MAGIC) return;
  const char *d = *(const char **)(frame + 4);
  if ((uptr)d < low) return;
  unsigned long count, offset, size, length;
  if (!read_number(&d, &count)) return;
  uptr at = a - frame;
  unsigned long offsets[64], sizes[64], lengths[64];
  const char *names[64];
  unsigned long n = 0;
  for (; n < count && n < 64; n++) {
    if (!read_number(&d, &offsets[n]) || !read_number(&d, &sizes[n]) || !read_number(&d, &lengths[n])) return;
    while (*d == ' ') d++;
    names[n] = d;
    d += lengths[n];
  }
  unsigned long pick = n, best = (unsigned long)-1;
  for (unsigned long i = 0; i < n; i++) {
    unsigned long gap = at < offsets[i] ? offsets[i] - at : at >= offsets[i] + sizes[i] ? at - (offsets[i] + sizes[i]) + 1 : 0;
    if (gap < best) best = gap, pick = i;
  }
  say("Address 0x%08lx is located in stack of thread T0 at offset %lu in frame\n", (unsigned long)a, (unsigned long)at);
  say("  This frame has %lu object(s):\n", n);
  for (unsigned long i = 0; i < n; i++) {
    say("    [%lu, %lu) '%.*s'", offsets[i], offsets[i] + sizes[i], (int)lengths[i], names[i]);
    if (i == pick && at < offsets[i]) say(" <== Memory access at offset %lu underflows this variable", (unsigned long)at);
    else if (i == pick && at >= offsets[i] + sizes[i]) say(" <== Memory access at offset %lu overflows this variable", (unsigned long)at);
    else if (i == pick) say(" <== Memory access at offset %lu is inside this variable", (unsigned long)at);
    say("\n");
  }
}

static void describe_global(uptr a) {
  for (int l = 0; l < global_lists; l++) {
    for (uptr i = 0; i < global_counts[l]; i++) {
      Global *g = &globals[l][i];
      if (a < g->beg || a >= g->beg + g->size_with_redzone) continue;
      if (a >= g->beg + g->size) say("0x%08lx is located %lu bytes after global variable '%s' defined in '%s' (0x%08lx) of size %lu\n", (unsigned long)a, (unsigned long)(a - g->beg - g->size), g->name, g->module_name, (unsigned long)g->beg, (unsigned long)g->size);
      else say("0x%08lx is located %lu bytes inside of global variable '%s' defined in '%s' (0x%08lx) of size %lu\n", (unsigned long)a, (unsigned long)(a - g->beg), g->name, g->module_name, (unsigned long)g->beg, (unsigned long)g->size);
      return;
    }
  }
  for (int l = 0; l < global_lists; l++) {
    for (uptr i = 0; i < global_counts[l]; i++) {
      Global *g = &globals[l][i];
      if (a >= g->beg || g->beg - a > 64) continue;
      say("0x%08lx is located %lu bytes before global variable '%s' defined in '%s' (0x%08lx) of size %lu\n", (unsigned long)a, (unsigned long)(g->beg - a), g->name, g->module_name, (unsigned long)g->beg, (unsigned long)g->size);
      return;
    }
  }
}

static _Noreturn void report_access(uptr a, uptr size, int write) {
  uptr bad = first_bad(a, size ? size : 1);
  if (!bad) bad = a;
  unsigned char v = (unsigned char)*shadow(bad);
  if (v > 0 && v < 8) v = (unsigned char)*shadow(bad + 8);
  const char *kind = "unknown-crash";
  switch (v) {
    case HEAP_LEFT: case HEAP_RIGHT: kind = "heap-buffer-overflow"; break;
    case HEAP_FREED: kind = "heap-use-after-free"; break;
    case STACK_LEFT: kind = "stack-buffer-underflow"; break;
    case STACK_MID: case STACK_RIGHT: kind = "stack-buffer-overflow"; break;
    case STACK_AFTER_RETURN: kind = "stack-use-after-return"; break;
    case STACK_SCOPE: kind = "stack-use-after-scope"; break;
    case GLOBAL_REDZONE: kind = "global-buffer-overflow"; break;
    case ALLOCA_LEFT: case ALLOCA_RIGHT: kind = "dynamic-stack-buffer-overflow"; break;
    case CONTAINER: kind = "container-overflow"; break;
    case LOW_MEMORY: kind = "SEGV"; break;
  }
  if (v == LOW_MEMORY) {
    fflush(stdout);
    say("=================================================================\n");
    say("==1==ERROR: AddressSanitizer: SEGV on unknown address 0x%08lx\n", (unsigned long)a);
    say("The signal is caused by a %s memory access.\n", write ? "WRITE" : "READ");
    if (a < 4096) say("Hint: address points to the zero page, so this is probably a null pointer.\n");
    else say("Hint: the address is below all of the program's memory, so the pointer is probably garbage.\n");
    trace();
    finish("SEGV");
  }
  begin(kind, a);
  say("%s of size %lu at 0x%08lx thread T0\n", write ? "WRITE" : "READ", (unsigned long)size, (unsigned long)a);
  trace();
  if (v == HEAP_LEFT || v == HEAP_RIGHT || v == HEAP_FREED) describe_heap(bad);
  else if (v == GLOBAL_REDZONE) describe_global(bad);
  else if (v == STACK_LEFT || v == STACK_MID || v == STACK_RIGHT || v == STACK_SCOPE || v == STACK_AFTER_RETURN) describe_stack(bad);
  else if (v == ALLOCA_RIGHT) say("0x%08lx is past the end of a variable-length array\n", (unsigned long)a);
  else if (v == ALLOCA_LEFT) say("0x%08lx is before the start of a variable-length array\n", (unsigned long)a);
  say("\n");
  finish(kind);
}

static void check_range(uptr a, uptr size, int write) {
  if (size && first_bad(a, size)) report_access(a, size, write);
}

#define REPORT(n) \
  _Noreturn void __asan_report_load##n(uptr a) { report_access(a, n, 0); } \
  _Noreturn void __asan_report_store##n(uptr a) { report_access(a, n, 1); } \
  void __asan_load##n(uptr a) { if (first_bad(a, n)) report_access(a, n, 0); } \
  void __asan_store##n(uptr a) { if (first_bad(a, n)) report_access(a, n, 1); }

REPORT(1)
REPORT(2)
REPORT(4)
REPORT(8)
REPORT(16)

_Noreturn void __asan_report_load_n(uptr a, uptr size) { report_access(a, size, 0); }
_Noreturn void __asan_report_store_n(uptr a, uptr size) { report_access(a, size, 1); }
void __asan_loadN(uptr a, uptr size) { check_range(a, size, 0); }
void __asan_storeN(uptr a, uptr size) { check_range(a, size, 1); }

void *__asan_memcpy(void *to, const void *from, size_t size) {
  check_range((uptr)from, size, 0);
  check_range((uptr)to, size, 1);
  return memcpy(to, from, size);
}

void *__asan_memmove(void *to, const void *from, size_t size) {
  check_range((uptr)from, size, 0);
  check_range((uptr)to, size, 1);
  return memmove(to, from, size);
}

void *__asan_memset(void *to, int value, size_t size) {
  check_range((uptr)to, size, 1);
  return memset(to, value, size);
}

void __asan_init(void) {
  static int ready;
  if (ready) return;
  ready = 1;
  uptr base = (uptr)&__global_base;
  for (uptr a = 0; a < base; a += 8) *shadow(a) = (signed char)LOW_MEMORY;
}

void __asan_version_mismatch_check_v8(void) {}
void __asan_handle_no_return(void) {}
void __asan_before_dynamic_init(const char *module) { (void)module; }
void __asan_after_dynamic_init(void) {}
int __asan_option_detect_stack_use_after_return = 0;

void __asan_register_globals(Global *list, uptr count) {
  if (global_lists < 64) {
    globals[global_lists] = list;
    global_counts[global_lists++] = count;
  }
  for (uptr i = 0; i < count; i++) {
    Global *g = &list[i];
    mark_addressable(g->beg, g->size);
    fill_shadow(round_up(g->beg + g->size, 8), g->beg + g->size_with_redzone, GLOBAL_REDZONE);
  }
}

void __asan_unregister_globals(Global *list, uptr count) {
  (void)list;
  (void)count;
}

#define SET_SHADOW(name, value) \
  void __asan_set_shadow_##name(uptr at, uptr size) { memset((void *)at, value, size); }

SET_SHADOW(00, 0x00)
SET_SHADOW(f1, 0xf1)
SET_SHADOW(f2, 0xf2)
SET_SHADOW(f3, 0xf3)
SET_SHADOW(f5, 0xf5)
SET_SHADOW(f8, 0xf8)

void __asan_poison_stack_memory(uptr a, uptr size) { fill_shadow(a & ~(uptr)7, round_up(a + size, 8), STACK_SCOPE); }
void __asan_unpoison_stack_memory(uptr a, uptr size) { fill_shadow(a & ~(uptr)7, round_up(a + size, 8), 0); }

void __asan_alloca_poison(uptr a, uptr size) {
  uptr left = a - ALLOCA_REDZONE;
  uptr end = a + size;
  uptr right = round_up(end, ALLOCA_REDZONE);
  fill_shadow(left, a, ALLOCA_LEFT);
  mark_addressable(a, size);
  fill_shadow(round_up(end, 8), right + ALLOCA_REDZONE, ALLOCA_RIGHT);
}

void __asan_allocas_unpoison(uptr top, uptr bottom) {
  if (!top || top > bottom) return;
  fill_shadow(top & ~(uptr)7, bottom, 0);
}

void __sanitizer_annotate_contiguous_container(const void *beg, const void *end, const void *old_mid, const void *new_mid) {
  (void)beg;
  (void)end;
  (void)old_mid;
  (void)new_mid;
}

void __sanitizer_annotate_double_ended_contiguous_container(const void *storage_beg, const void *storage_end, const void *old_beg, const void *old_end, const void *new_beg, const void *new_end) {
  (void)storage_beg;
  (void)storage_end;
  (void)old_beg;
  (void)old_end;
  (void)new_beg;
  (void)new_end;
}

static uptr right_redzone(uptr size) {
  if (size <= 256) return 32;
  if (size <= 4096) return 128;
  if (size <= 65536) return 512;
  return 2048;
}

static uptr span(Chunk *c, uptr user) {
  return (user - c->raw) + round_up(c->size, 8) + right_redzone(c->size);
}

static void release_quarantine(size_t keep) {
  while (quarantine_head && quarantine_bytes > keep) {
    Chunk *c = quarantine_head;
    uptr user = (uptr)c + sizeof(Chunk);
    quarantine_head = (Chunk *)(uptr)c->next;
    if (!quarantine_head) quarantine_tail = NULL;
    quarantine_bytes -= span(c, user);
    __real_free((void *)(uptr)c->raw);
  }
}

static void *allocate(size_t size, size_t align) {
  if (align < 16) align = 16;
  if (size > ((size_t)1 << 31) || align > ((size_t)1 << 24)) {
    errno = ENOMEM;
    return NULL;
  }
  uptr total = LEFT_REDZONE + (align > 16 ? align : 0) + round_up(size, 8) + right_redzone(size);
  void *raw = __real_malloc(total);
  if (!raw) {
    release_quarantine(0);
    raw = __real_malloc(total);
    if (!raw) {
      errno = ENOMEM;
      return NULL;
    }
  }
  uptr r = (uptr)raw;
  uptr user = round_up(r + LEFT_REDZONE, align);
  fill_shadow(r, user, HEAP_LEFT);
  mark_addressable(user, size);
  fill_shadow(round_up(user + size, 8), r + total, HEAP_RIGHT);
  Chunk *c = (Chunk *)(user - sizeof(Chunk));
  c->magic = LIVE;
  c->size = (uint32_t)size;
  c->raw = (uint32_t)r;
  c->next = 0;
  return (void *)user;
}

static _Noreturn void report_free(uptr user, const char *what) {
  Chunk *c = chunk_at(user);
  fflush(stdout);
  say("=================================================================\n");
  if (c && c->magic == DEAD) {
    say("==1==ERROR: AddressSanitizer: attempting double-free on 0x%08lx in thread T0:\n", (unsigned long)user);
    trace();
    say("0x%08lx is located 0 bytes inside of %u-byte region [0x%08lx,0x%08lx), which was freed earlier\n\n", (unsigned long)user, c->size, (unsigned long)user, (unsigned long)(user + c->size));
    finish("double-free");
  }
  say("==1==ERROR: AddressSanitizer: attempting %s on address which was not malloc()-ed: 0x%08lx in thread T0\n", what, (unsigned long)user);
  trace();
  if (user >= (uptr)&__global_base) {
    unsigned char v = (unsigned char)*shadow(user);
    if (v == HEAP_RIGHT || v == HEAP_LEFT || poisoned(user) == 0) describe_heap(user);
  }
  say("\n");
  finish("bad-free");
}

static void release(void *ptr, const char *what) {
  if (!ptr) return;
  uptr user = (uptr)ptr;
  Chunk *c = chunk_at(user);
  if (!c || c->magic != LIVE) report_free(user, what);
  c->magic = DEAD;
  fill_shadow(user, round_up(user + c->size, 8), HEAP_FREED);
  c->next = 0;
  if (quarantine_tail) quarantine_tail->next = (uint32_t)(uptr)c;
  else quarantine_head = c;
  quarantine_tail = c;
  quarantine_bytes += span(c, user);
  release_quarantine(QUARANTINE_BYTES);
}

void *__wrap_malloc(size_t size) { return allocate(size, 16); }

void __wrap_free(void *ptr) { release(ptr, "free"); }

void *__wrap_calloc(size_t count, size_t size) {
  if (size && count > SIZE_MAX / size) {
    errno = ENOMEM;
    return NULL;
  }
  void *p = allocate(count * size, 16);
  if (p) memset(p, 0, count * size);
  return p;
}

void *__wrap_realloc(void *ptr, size_t size) {
  if (!ptr) return allocate(size, 16);
  Chunk *c = chunk_at((uptr)ptr);
  if (!c || c->magic != LIVE) report_free((uptr)ptr, "realloc");
  void *p = allocate(size, 16);
  if (!p) return NULL;
  memcpy(p, ptr, c->size < size ? c->size : size);
  release(ptr, "realloc");
  return p;
}

void *__wrap_aligned_alloc(size_t align, size_t size) {
  if (!align || (align & (align - 1))) {
    errno = EINVAL;
    return NULL;
  }
  return allocate(size, align);
}

int __wrap_posix_memalign(void **out, size_t align, size_t size) {
  if (!align || (align & (align - 1)) || align % sizeof(void *)) return EINVAL;
  void *p = allocate(size, align);
  if (!p) return ENOMEM;
  *out = p;
  return 0;
}

size_t __wrap_malloc_usable_size(void *ptr) {
  Chunk *c = ptr ? chunk_at((uptr)ptr) : NULL;
  return c && c->magic == LIVE ? c->size : 0;
}
