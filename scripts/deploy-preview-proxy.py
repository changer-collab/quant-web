"""Publish the Git-tracked QuantForge preview proxy to its isolated runtime."""

import argparse
import base64
import fcntl
import http.client
import json
import os
from pathlib import Path
import re
import signal
import socket
import stat
import subprocess
import tempfile
import time


def run(command):
    result = subprocess.run(command, capture_output=True, check=False, text=True)
    if result.returncode:
        # The Caddyfile may contain a password hash. Keep command output private.
        raise RuntimeError(f"{Path(command[0]).name} {command[1]} failed ({result.returncode})")
    return result.stdout


def render(template, values):
    def replace(match):
        value = str(values[match[1]])
        if any(char in value for char in '\r\n"\\') or '{$' in value:
            raise ValueError(f"Invalid value for {match[1]}")
        return value

    return re.sub(r"\{\$(QF_PREVIEW_[A-Z_]+)(?::[^}]*)?\}", replace, template)


def verify(port, auth, *, check_api=True):
    cases = [
        ("/", False, 401),
        ("/", True, 200),
        ("/demo/", False, 200),
        ("/demo/report.html", False, 200),
        ("/api/internal/tasks/pending", True, 404),
    ]
    if check_api:
        cases.extend([("/api/strategies", False, 401), ("/api/strategies", True, 200)])
    for path, authenticated, expected in cases:
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        try:
            headers = {"Host": "quantforge.yaozhineng.com"}
            if authenticated:
                headers["Authorization"] = auth
            connection.request("GET", path, headers=headers)
            response = connection.getresponse()
            body = response.read()
            if response.status != expected:
                raise RuntimeError(f"{path} returned {response.status}, expected {expected}")
            if path == "/api/strategies" and authenticated:
                content_type = response.getheader("Content-Type", "").split(";", 1)[0].lower()
                if content_type != "application/json" or not isinstance(json.loads(body), list):
                    raise RuntimeError(f"{path} did not return a JSON strategy list")
        finally:
            connection.close()


def wait_until_ready(port, auth, *, check_api=True):
    deadline = time.monotonic() + 8
    while True:
        try:
            verify(port, auth, check_api=check_api)
            return
        except (OSError, RuntimeError, ValueError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.2)


def write_atomic(path, content, mode):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf-8", delete=False) as file:
        temp = Path(file.name)
        try:
            file.write(content)
            file.flush()
            os.fchmod(file.fileno(), mode)
            os.fsync(file.fileno())
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def check_proxy_process(pid, config):
    process = Path("/proc") / str(pid)
    args = (process / "cmdline").read_bytes().split(b"\0")
    if (
        process.stat().st_uid != os.geteuid()
        or (process / "exe").resolve().name != "caddy"
        or b"run" not in args
        or b"--resume" in args
        or os.fsencode(config) not in args
    ):
        raise RuntimeError("PID does not match the isolated QuantForge Caddy process")


def reload_proxy(pid, config):
    check_proxy_process(pid, config)
    os.kill(pid, signal.SIGUSR1)


def deploy(root, demo_root):
    repo = Path(__file__).resolve().parents[1]
    runtime = root / "runtime"
    config = runtime / "quantforge-validation.Caddyfile"
    caddy = os.environ.get("CADDY_BIN", "caddy")
    port = int(os.environ.get("QF_PREVIEW_PORT", "10988"))
    upstream = os.environ.get("QF_PREVIEW_API", "127.0.0.1:3002")
    if not 1 <= port <= 65535 or not re.fullmatch(r"127\.0\.0\.1:\d{1,5}", upstream):
        raise ValueError("Preview proxy and API must use valid loopback listener values")
    template = run(["git", "-C", str(repo), "show", "HEAD:deploy/preview.Caddyfile"])
    pid = int((runtime / "caddy.pid").read_text())
    check_proxy_process(pid, config)
    mode = stat.S_IMODE(config.stat().st_mode) & 0o600
    original = config.read_text(encoding="utf-8")
    credentials = json.loads((runtime / "quantforge-validation.credentials.json").read_text())
    username = credentials["username"]
    if not re.fullmatch(r"[A-Za-z0-9_.-]+", username):
        raise RuntimeError("Invalid preview username")
    accounts = re.findall(r"(?m)^\s*(\w[\w.-]*)[ \t]+(\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53})[ \t]*$", original)
    if len(accounts) != 1 or accounts[0][0] != username:
        raise RuntimeError("Expected one matching bcrypt account in the current preview proxy")
    auth = "Basic " + base64.b64encode(f"{username}:{credentials['password']}".encode()).decode("ascii")
    values = {
        "QF_PREVIEW_PORT": port,
        "QF_PREVIEW_API": upstream,
        "QF_PREVIEW_WEB_ROOT": root / "repo" / "apps" / "web" / "dist",
        "QF_PREVIEW_DEMO_ROOT": demo_root,
        "QF_PREVIEW_USER": username,
        "QF_PREVIEW_PASSWORD_HASH": accounts[0][1],
    }
    candidate = render(template, values)
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        stage_port = listener.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix=".qf-preview-stage-", dir=runtime) as directory:
        staged = Path(directory) / "Caddyfile"
        staged.write_text(render(template, {**values, "QF_PREVIEW_PORT": stage_port}), encoding="utf-8")
        run([caddy, "validate", "--config", str(staged), "--adapter", "caddyfile"])
        with subprocess.Popen(
            [caddy, "run", "--config", str(staged), "--adapter", "caddyfile"],
            env={**os.environ, "XDG_CONFIG_HOME": directory, "XDG_DATA_HOME": directory},
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        ) as process:
            try:
                wait_until_ready(stage_port, auth)
            finally:
                if process.poll() is None:
                    process.terminate()

    backup = runtime / f"{config.name}.backup-{time.time_ns()}"
    write_atomic(backup, original, mode)
    write_atomic(config, candidate, mode)
    try:
        run([caddy, "validate", "--config", str(config), "--adapter", "caddyfile"])
        reload_proxy(pid, config)
        wait_until_ready(port, auth)
    except BaseException:
        write_atomic(config, original, mode)
        reload_proxy(pid, config)
        wait_until_ready(port, auth, check_api=False)
        raise
    print(f"QuantForge preview verified. Previous configuration saved to {backup}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("validation_root", type=Path)
    parser.add_argument("demo_root", type=Path, help="Directory containing demo/index.html")
    args = parser.parse_args()
    root = args.validation_root.resolve(strict=True)
    demo_root = args.demo_root.resolve(strict=True)
    if not (demo_root / "demo" / "index.html").is_file():
        parser.error("demo_root must contain demo/index.html")
    with (root / "runtime" / ".preview-proxy-deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        deploy(root, demo_root)


if __name__ == "__main__":
    main()
