import os, pty, select, sys, time, re, fcntl, termios, struct, signal

cmd = sys.argv[1]
expect = sys.argv[2]
timeout = int(sys.argv[3]) if len(sys.argv) > 3 else 120

pid, fd = pty.fork()
if pid == 0:
    os.environ["TERM"] = "xterm-256color"
    os.environ["COLUMNS"] = "120"
    os.environ["LINES"] = "40"
    os.execvp("opencode", ["opencode", "--standalone"])

fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))
buf = b""
start = time.time()
sent = False
ansi = re.compile(rb"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)|\x1b[()][A-Z0-9]")

def clean(b):
    return ansi.sub(b"", b).decode("utf-8", "replace")

try:
    while time.time() - start < timeout:
        r, _, _ = select.select([fd], [], [], 0.2)
        if r:
            try:
                chunk = os.read(fd, 65536)
            except OSError:
                break
            if not chunk:
                break
            buf += chunk
        if not sent and time.time() - start > 8:
            os.write(fd, cmd.encode())
            time.sleep(1.5)
            os.write(fd, b"\t")
            time.sleep(0.5)
            os.write(fd, b"\r")
            time.sleep(2.0)
            os.write(fd, b"\r")
            sent = True
        if sent and expect in clean(buf):
            time.sleep(1.5)
            break
finally:
    try:
        os.write(fd, b"\x03")
        time.sleep(0.4)
        os.write(fd, b"\x03")
        time.sleep(0.4)
    except Exception:
        pass
    try:
        os.kill(pid, signal.SIGTERM)
    except Exception:
        pass

text = clean(buf)
ok = expect in text
print("FOUND" if ok else "NOT FOUND", expect)
sys.exit(0 if ok else 1)
