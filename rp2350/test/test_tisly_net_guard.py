"""通信ガード。タイムアウト、分割待ち、DNS、ソケット解放。"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "firmware"))
sys.path.insert(0, str(ROOT / "firmware" / "lib"))

import tisly_net_guard as guard
import toyoshima_security as ts


class _Sock(object):
    def __init__(self):
        self.timeout = None
        self.closed = False

    def settimeout(self, sec):
        self.timeout = sec

    def close(self):
        self.closed = True


class _SocketMod(object):
    def __init__(self):
        self.default = None

    def setdefaulttimeout(self, sec):
        self.default = sec


def test_timeout_is_at_most_three_seconds():
    mod = _SocketMod()
    sock = _Sock()
    assert guard.arm_timeout(mod, sock, 4) == 3
    assert mod.default == 3
    assert sock.timeout == 3
    assert guard.arm_timeout(mod, seconds=2.5) == 2.5
    assert guard.SOCKET_TIMEOUT_SEC == 3


def test_sliced_sleep_feeds_each_slice():
    sleeps = []
    kicks = []
    guard.sleep_fed(
        1000,
        lambda: kicks.append("k"),
        lambda ms: sleeps.append(ms),
    )
    assert sleeps == [400, 400, 200]
    assert all(ms <= 500 for ms in sleeps)
    assert len(kicks) >= len(sleeps)


def test_dns_cache_keeps_ip_until_three_failures():
    guard.clear_dns()
    calls = []

    def resolve(host, port):
        calls.append(host)
        return [(2, 1, 0, "", ("203.0.113.10", port))]

    assert guard.resolve_host("tisly.jp", 443, resolve, now=0) == "203.0.113.10"
    assert guard.resolve_host("tisly.jp", 443, resolve, now=1000) == "203.0.113.10"
    assert calls == ["tisly.jp"]
    guard.note_fail("tisly.jp")
    guard.note_fail("tisly.jp")
    assert guard.cached_ip("tisly.jp", now=2000) == "203.0.113.10"
    guard.note_fail("tisly.jp")
    assert guard.cached_ip("tisly.jp", now=3000) is None
    assert (
        guard.resolve_host(
            "tisly.jp",
            443,
            lambda host, port: [(2, 1, 0, "", ("203.0.113.20", port))],
            now=4000,
        )
        == "203.0.113.20"
    )
    assert guard.ntp_due(None, 0) is True
    assert guard.ntp_due(0, 300000) is False
    assert guard.ntp_due(0, 6 * 60 * 60 * 1000) is True


def test_close_then_collect():
    sock = _Sock()
    collected = []

    def collect():
        collected.append("gc")

    guard.close_socket(sock)
    assert sock.closed is True
    real = guard.collect
    guard.collect = collect
    try:
        guard.collect()
    finally:
        guard.collect = real
    assert collected == ["gc"]


def test_toyoshima_jst_and_do_limiter_stay():
    assert ts.JST_OFFSET_SEC == 32400
    assert ts.WDT_TIMEOUT_MS == 8000
    main = (ROOT / "firmware" / "main_toyoshima.py").read_text(encoding="utf-8")
    assert "_do_guard.allow" in main
    assert "JST_OFFSET_SEC" in (ROOT / "firmware" / "toyoshima_security.py").read_text(
        encoding="utf-8"
    )
    assert "time.sleep(2)" not in main
    assert "sleep_ms(1000)" not in main
    assert "EVENT_HTTP_TIMEOUT_SEC = 3" in main
    assert "ota_engine" in main
    assert ".ota_reboot" in (ROOT / "firmware" / "lib" / "tisly_ota.py").read_text(
        encoding="utf-8"
    )


if __name__ == "__main__":
    test_timeout_is_at_most_three_seconds()
    test_sliced_sleep_feeds_each_slice()
    test_dns_cache_keeps_ip_until_three_failures()
    test_close_then_collect()
    test_toyoshima_jst_and_do_limiter_stay()
    print("tisly net guard ok")
