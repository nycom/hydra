"""Find and kill stale background tasks left by delegation agents.

Kills: (1) wait loops (`while pgrep -f X` / `until ! pgrep -f X`) older than 60 s whose target X
matches no process except the loops, pgrep and sleep — pgrep -f matches the loop's own shell
line, so these never exit; (2) orphaned (ppid 1) test runners older than 2 h whose cwd is inside an
agent worktree (.claude/worktrees/), so a server the user started with nohup is never killed.
Reports other runners older than 3 h; never kills those.
Usage: python3 stale_sweep.py [--dry-run | --self-test]

Shared names: `RUNNER` (the orphan-runner pattern) and `classify` are importable and importing this
file runs nothing (main is behind `if __name__ == "__main__"`). Another sweeper should load them with
importlib from the installed plugin, newest version of
~/.claude/plugins/cache/<marketplace>/hydra/<version>/skills/run/stale_sweep.py, not copy the regex.
"""
import contextlib, importlib.util, io, os, re, signal, subprocess, sys

RUNNER = re.compile(
    r"pytest|surefire|plexus-classworlds|launcher\.Launcher|playwright|vitest|java .*-jar "
    # the rest name a command as a whole word: at the start, after a space or after a "/"
    r"|(?:^|[\s/])(?:jest|_?mocha)(?:\.js)?(?=\s|$)|/jest-worker/build/"
    r"|(?:^|[\s/])node (?:-\S+ (?:[^-\s]\S* )?)*--test(?=\s|$)"
    r"|(?:^|[\s/])go test(?=\s|$)|\.test -test\.[a-z]"  # go test, and the binary it builds
    r"|(?:^|[\s/])cargo(?:-nextest)?(?: \+\S+)? (?:test|nextest)(?=\s|$)"
    r"|/target/(?:[^/\s]+/){1,2}deps/[^/\s]+-[0-9a-f]{16}(?=\s|$)"  # cargo's test binary
    r"|Gradle Test Executor \d"  # a test worker, never the daemon
)
LOOP = re.compile(r"(?:while|until !) pgrep -f ([\"'])(.+?)\1")


def secs(etime):
    days, _, rest = etime.partition("-") if "-" in etime else ("0", "", etime)
    parts = [int(p) for p in rest.split(":")]
    while len(parts) < 3:
        parts.insert(0, 0)
    h, m, s = parts
    return int(days) * 86400 + h * 3600 + m * 60 + s


def procs(out=None):
    if out is None:
        out = subprocess.run(["ps", "-axo", "pid=,ppid=,etime=,command="], capture_output=True, text=True).stdout
    for line in out.splitlines():
        parts = line.split(None, 3)
        if len(parts) == 4:  # zombies and kernel tasks can print no command
            pid, ppid, et, cmd = parts
            yield int(pid), int(ppid), secs(et), cmd


def proc_cwd(pid):
    out = subprocess.run(["lsof", "-a", "-p", str(pid), "-d", "cwd", "-Fn"], capture_output=True, text=True).stdout
    return next((l[1:] for l in out.splitlines() if l.startswith("n")), "")


def classify(ps, cwd=proc_cwd):
    """ps: [(pid, ppid, age_s, cmd)] -> (kill [(proc, why)], report [proc])."""
    loops = [(p, LOOP.search(p[3])) for p in ps if LOOP.search(p[3])]
    loop_pids = {p[0] for p, _ in loops}
    kill, report = [], []
    for p, m in loops:
        try:
            rx = re.compile(m.group(2))
        except re.error:  # pgrep ERE Python can't parse: leave that loop alone, sweep the rest
            continue
        live = [q for q in ps if q[0] not in loop_pids and "pgrep" not in q[3] and "sleep" != q[3].split()[0] and rx.search(q[3])]
        if not live and p[2] > 60:
            kill.append((p, f"wait loop on '{m.group(2)}' with no target"))
    for p in ps:
        if p[0] in loop_pids or not RUNNER.search(p[3]) or "stale_sweep" in p[3]:
            continue
        if p[1] == 1 and p[2] > 7200 and "/.claude/worktrees/" in cwd(p[0]):
            kill.append((p, "orphaned test runner in an agent worktree"))
        elif p[2] > 10800:
            report.append(p)
    return kill, report


def self_test():
    assert secs("05") == 5 and secs("01:02") == 62 and secs("1:00:00") == 3600 and secs("2-00:00:01") == 172801
    loop = (10, 9, 600, '/bin/zsh -c while pgrep -f "mvnw|maven" >/dev/null; do sleep 5; done')
    young = (11, 9, 30, "zsh -c until ! pgrep -f 'launcher.Launcher -B test'; do sleep 5; done")
    sleep = (12, 10, 1, "sleep 5")
    kill, _ = classify([loop, young, sleep], cwd=lambda pid: "")
    assert [p[0] for p, _ in kill] == [10], kill  # stuck loop dies, <60 s loop spared
    mvn = (20, 1, 30, "java -cp /opt/homebrew/Cellar/maven/3.9.9/boot/plexus-classworlds.jar org.codehaus.plexus.classworlds.launcher.Launcher -B test")
    kill, _ = classify([loop, mvn], cwd=lambda pid: "")
    assert kill == [], kill  # target alive -> loop is legitimately waiting
    orphan = (30, 1, 24 * 86400, "python -m pytest tests/")
    owned = (31, 500, 4 * 3600, "node vitest run")
    fresh_orphan = (32, 1, 3600, "npx playwright test")
    nohup_jar = (33, 1, 24 * 86400, "java -jar app.jar")  # the user's own server, cwd outside worktrees
    cwds = {30: "/r/App/.claude/worktrees/w-fix1", 33: "/r/App"}
    kill, report = classify([orphan, owned, fresh_orphan, nohup_jar], cwd=lambda pid: cwds.get(pid, ""))
    assert [p[0] for p, _ in kill] == [30] and [p[0] for p in report] == [31, 33], (kill, report)
    bad = (40, 9, 600, "zsh -c while pgrep -f 'a(b' >/dev/null; do sleep 5; done")
    kill, _ = classify([bad, loop], cwd=lambda pid: "")
    assert [p[0] for p, _ in kill] == [10], kill  # unparseable target skipped, the rest still swept
    assert list(procs("  7     1 \n12 1 05 sleep 5\n")) == [(12, 1, 5, "sleep 5")]
    # runners added in 0.4.20: each is killed only under the unchanged rule; look-alikes never match
    wt = "/r/App/.claude/worktrees/w-fix1"
    runners = [
        "node /r/App/node_modules/.bin/jest --ci",
        "npx jest",
        "node /r/App/node_modules/jest/bin/jest.js --runInBand",
        "/usr/local/bin/node /r/App/node_modules/jest-worker/build/workers/processChild.js",
        "node /r/App/node_modules/.bin/mocha test/",
        "node /r/App/node_modules/mocha/bin/_mocha --exit",
        "node /r/App/node_modules/mocha/bin/mocha.js",
        "node --test",
        "node --import tsx --test-reporter=spec --test test/",
        "go test ./...",
        "/usr/local/go/bin/go test -count=1 ./...",
        "/var/folders/go-build123/b001/api.test -test.paniconexit0 -test.timeout=10m0s",
        "/Users/u/.rustup/toolchains/stable-aarch64-apple-darwin/bin/cargo test --workspace",
        "cargo +nightly test",
        "/Users/u/.cargo/bin/cargo-nextest nextest run",
        "/r/App/target/debug/deps/api-0123456789abcdef --nocapture",
        "/r/App/target/x86_64-unknown-linux-gnu/release/deps/api-0123456789abcdef",
        "java -cp /h/.gradle/caches/8.5/workerMain/gradle-worker.jar worker.org.gradle.process.internal.worker.GradleWorkerMain Gradle Test Executor 3",
    ]
    lookalikes = [
        "node /srv/majestic/server.js",
        "vim jest.config.js",
        "node /r/App/jest-project/server.js",
        "node /r/App/mocha-fixtures/app.js",
        "node server.js --test",
        "node --test-reporter=spec server.js",
        "node --test-only server.js",
        "go run ./cmd/test",
        "go testdata",
        "gopls serve",
        "/Users/u/.cargo/bin/rust-analyzer",
        "/Users/u/cargo/bin/server test",
        "cargo build --release",
        "cargo run -- test",
        "rustc --crate-name api --extern serde=/r/App/target/debug/deps/libserde-0123456789abcdef.rlib --out-dir /r/App/target/debug/deps",
        "/r/App/target/debug/api serve",
        "java -Xmx512m -cp /h/.gradle/wrapper/dists/gradle-8.5/lib/gradle-launcher-8.5.jar org.gradle.launcher.daemon.bootstrap.GradleDaemon 8.5",
        "java -cp /h/.gradle/caches/8.5/workerMain/gradle-worker.jar worker.org.gradle.process.internal.worker.GradleWorkerMain Gradle Worker Daemon 1",
        "java -classpath /r/App/gradle/wrapper/gradle-wrapper.jar org.gradle.wrapper.GradleWrapperMain test",
    ]
    # each word-bounded alternative probed one character off on the left and on the right
    runners += [
        "/usr/local/bin/jest", "npx mocha", "npx _mocha", "node /r/App/bin/jest.js", "node --import tsx --test",
        "/usr/local/go/bin/go test", "cargo test", "cargo +nightly test", "cargo nextest", "cargo-nextest nextest",
    ]
    lookalikes += [
        # glued on the left
        "node /r/App/node_modules/.bin/xjest", "xjest --ci", "mymocha test/", "node /r/App/bin/x_mocha",
        "xnode --test", "/usr/bin/xnode --import tsx --test", "xgo test ./...", "foocargo test", "foocargo +nightly test",
        "xcargo-nextest nextest run", "/r/xcargo nextest run",
        # glued on the right
        "jests", "jest-cli --ci", "jest.json", "node /r/App/bin/jest.jsx", "_mocha2", "mocha2 test/", "mochas",
        "node --testing", "go tests", "go test-tool", "go testing ./...", "cargo testing", "cargo nextestx",
        "cargo-nextest nextestx", "cargo +nightly testx",
        "/r/App/target/debug/deps/api-0123456789abcde", "/r/App/target/debug/deps/api-01234567890abcdef0",
        "/r/App/target/debug/deps/api-0123456789abcdeg", "/r/App/target/debug/deps/api-0123456789abcdeF",
        "java -cp /h/w.jar worker.GradleWorkerMain Gradle Test Executorx 3",
    ]
    for cmd in runners:
        assert RUNNER.search(cmd), cmd
    for cmd in lookalikes:
        assert not RUNNER.search(cmd), cmd
    day = 24 * 86400
    for i, cmd in enumerate(runners):
        kill, report = classify([(100 + i, 1, day, cmd)], cwd=lambda pid: wt)
        assert [p[0] for p, _ in kill] == [100 + i] and report == [], ("orphan in a worktree not killed", cmd, kill, report)
        kill, report = classify([(100 + i, 1, day, cmd)], cwd=lambda pid: "/r/App")
        assert kill == [] and [p[0] for p in report] == [100 + i], ("orphan outside a worktree must be reported only", cmd, kill, report)
        kill, report = classify([(100 + i, 500, day, cmd)], cwd=lambda pid: wt)
        assert kill == [] and [p[0] for p in report] == [100 + i], ("owned runner must be reported only", cmd, kill, report)
        kill, report = classify([(100 + i, 1, 3600, cmd)], cwd=lambda pid: wt)
        assert kill == [] and report == [], ("orphan under 2 h must be left alone", cmd, kill, report)
    for i, cmd in enumerate(lookalikes):
        kill, report = classify([(200 + i, 1, day, cmd)], cwd=lambda pid: wt)
        assert kill == [] and report == [], ("look-alike matched", cmd, kill, report)
    # another sweeper loads this file by path: that must only define names, and RUNNER must be the same
    spec = importlib.util.spec_from_file_location("stale_sweep_shared", __file__)
    shared = importlib.util.module_from_spec(spec)
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        spec.loader.exec_module(shared)
    assert out.getvalue() == "", ("importing must print nothing", out.getvalue())
    assert shared.RUNNER.pattern == RUNNER.pattern and callable(shared.classify)
    for cmd in ("java -jar some-server.jar", "python -m pytest tests/",
                "java -cp /opt/maven/boot/plexus-classworlds.jar org.codehaus.plexus.classworlds.launcher.Launcher -B test"):
        assert shared.RUNNER.search(cmd), cmd
    print("self-test ok")


def main(dry):
    me = os.getpid()
    kill, report = classify([p for p in procs() if p[0] != me])
    for (pid, ppid, s, cmd), why in kill:
        print(f"{'WOULD KILL' if dry else 'KILLED'} {pid} ({why}, {s // 60} min): {cmd[:140]}")
        if not dry:
            try:
                os.kill(pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
    for pid, ppid, s, cmd in report:
        print(f"LONG-RUNNING {pid} ppid={ppid} {s // 60} min: {cmd[:140]}")
    if not kill and not report:
        print("clean")


if __name__ == "__main__":
    self_test() if "--self-test" in sys.argv else main("--dry-run" in sys.argv)
