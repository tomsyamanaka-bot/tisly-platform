#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

/*
 * 一段では作れない MKD の親を補う。
 * root の処理ではディレクトリを足さない。
 * ログイン後の現場ユーザーだけが対象。
 */

static int (*real_mkdir)(const char *, mode_t);

static int ensure_real(void) {
  if (!real_mkdir) {
    real_mkdir = (int (*)(const char *, mode_t))dlsym(RTLD_NEXT, "mkdir");
  }
  return real_mkdir != NULL;
}

static int make_parents(const char *path, mode_t mode) {
  char buf[4096];
  size_t len = strlen(path);
  char *cursor;
  if (len == 0 || len >= sizeof(buf)) {
    errno = ENAMETOOLONG;
    return -1;
  }
  memcpy(buf, path, len + 1);
  for (cursor = buf + 1; *cursor; cursor++) {
    if (*cursor != '/') continue;
    *cursor = '\0';
    if (buf[0] != '\0' &&
        real_mkdir(buf, mode) != 0 &&
        errno != EEXIST) {
      return -1;
    }
    *cursor = '/';
  }
  errno = 0;
  return real_mkdir(path, mode);
}

int mkdir(const char *path, mode_t mode) {
  int rc;
  if (!ensure_real()) {
    errno = ENOSYS;
    return -1;
  }
  rc = real_mkdir(path, mode);
  if (rc == 0 || path == NULL) return rc;
  if (errno != ENOENT) return rc;
  if (geteuid() == 0) return rc;
  if (strchr(path, '/') == NULL) return rc;
  return make_parents(path, mode);
}
