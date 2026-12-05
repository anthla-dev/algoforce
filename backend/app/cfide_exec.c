/*
 * cfide-exec: tiny launcher used by sandbox.py.
 *
 *   cfide-exec <report-fd> <program> [args...]
 *
 * Why it exists: Linux keeps a process's peak RSS across exec(), so a program
 * forked directly from the Python server would report the server's memory as its
 * own peak. Forking from this small process keeps ru_maxrss accurate.
 *
 * It forks, puts the child in its own process group (the watchdog kills that group),
 * execs the program, waits with wait4(), and writes two lines to <report-fd>:
 *   pid <child-pid>
 *   exit <exit-code or -1> <signal or 0> <user-usec> <sys-usec> <maxrss-kb>
 */
#define _GNU_SOURCE
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc < 3) {
        fprintf(stderr, "usage: cfide-exec <report-fd> <program> [args...]\n");
        return 2;
    }
    int fd = atoi(argv[1]);
    FILE *report = fdopen(fd, "w");
    if (!report) {
        perror("cfide-exec: report fd");
        return 2;
    }
    setvbuf(report, NULL, _IONBF, 0);

    pid_t pid = fork();
    if (pid < 0) {
        perror("cfide-exec: fork");
        return 2;
    }
    if (pid == 0) {
        setpgid(0, 0);
        close(fd);
        execvp(argv[2], argv + 2);
        fprintf(stderr, "cfide-exec: cannot execute %s: %s\n", argv[2], strerror(errno));
        _exit(127);
    }
    setpgid(pid, pid); /* also set from the parent so there is no race with the watchdog */
    fprintf(report, "pid %d\n", (int)pid);

    int status;
    struct rusage ru;
    while (wait4(pid, &status, 0, &ru) < 0) {
        if (errno != EINTR) {
            perror("cfide-exec: wait4");
            return 2;
        }
    }
    long long user = (long long)ru.ru_utime.tv_sec * 1000000LL + ru.ru_utime.tv_usec;
    long long sys = (long long)ru.ru_stime.tv_sec * 1000000LL + ru.ru_stime.tv_usec;
    fprintf(report, "exit %d %d %lld %lld %ld\n",
            WIFEXITED(status) ? WEXITSTATUS(status) : -1,
            WIFSIGNALED(status) ? WTERMSIG(status) : 0,
            user, sys, ru.ru_maxrss);
    return 0;
}
