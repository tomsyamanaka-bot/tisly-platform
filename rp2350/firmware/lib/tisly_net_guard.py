"""通信の待ちを 3 秒で切る。
キャッシュはメモリだけ。
Flash へは書かない。
"""

import time

SOCKET_TIMEOUT_SEC = 3
DNS_TTL_MS = 6 * 60 * 60 * 1000
DNS_FAILS_BEFORE_FLUSH = 3
SLEEP_SLICE_MS = 400
NTP_PERIOD_MS = 6 * 60 * 60 * 1000

_dns = {}


def now_ms():
    """基板は ticks、ホストは秒。"""
    ticks = getattr(time, "ticks_ms", None)
    if ticks is not None:
        try:
            return int(ticks())
        except Exception:
            pass
    return int(time.time() * 1000)


def feed(kick):
    """給餌の失敗では落とさない。"""
    if kick is None:
        return
    try:
        kick()
    except Exception:
        pass


def sleep_fed(total_ms, kick=None, sleep_ms=None):
    """1 秒以上まとめない。
    400ms ごとに給餌する。
    """
    left = int(total_ms)
    if left < 0:
        left = 0
    sleeper = sleep_ms
    if sleeper is None:
        sleeper = getattr(time, "sleep_ms", None)
    while left > 0:
        feed(kick)
        step = SLEEP_SLICE_MS if left > SLEEP_SLICE_MS else left
        if step > 500:
            step = 500
        if step < 1:
            step = 1
        if sleeper is not None:
            sleeper(int(step))
        else:
            time.sleep(step / 1000.0)
        left -= step
    feed(kick)


def ntp_due(last_ms, now=None):
    """起動時と 6 時間ごと。
    5 分心拍では取り直さない。
    """
    if last_ms is None:
        return True
    current = now_ms() if now is None else int(now)
    return current - int(last_ms) >= NTP_PERIOD_MS


def cached_ip(host, now=None):
    """TTL 内かつ失敗 3 回未満。"""
    row = _dns.get(host)
    if not row:
        return None
    ip = row.get("ip")
    if not ip:
        return None
    if int(row.get("fails", 0)) >= DNS_FAILS_BEFORE_FLUSH:
        return None
    current = now_ms() if now is None else int(now)
    age = current - int(row.get("at", 0))
    if age < 0 or age >= DNS_TTL_MS:
        return None
    return ip


def remember(host, ip, now=None):
    """解決結果をメモリへ置く。"""
    current = now_ms() if now is None else int(now)
    _dns[host] = {"ip": ip, "at": current, "fails": 0}


def note_ok(host):
    """成功したら失敗回数を戻す。"""
    row = _dns.get(host)
    if row is None:
        return
    row["fails"] = 0


def note_fail(host):
    """連続 3 回でキャッシュを捨てる。"""
    row = _dns.get(host)
    if row is None:
        _dns[host] = {"ip": None, "at": 0, "fails": 1}
        return 1
    fails = int(row.get("fails", 0)) + 1
    row["fails"] = fails
    if fails >= DNS_FAILS_BEFORE_FLUSH:
        _dns.pop(host, None)
    return fails


def resolve_host(host, port, getaddrinfo, kick=None, now=None):
    """キャッシュが生きていれば引かない。"""
    found = cached_ip(host, now)
    if found:
        feed(kick)
        return found
    feed(kick)
    infos = getaddrinfo(host, port)
    feed(kick)
    sockaddr = infos[0][-1]
    ip = sockaddr[0] if isinstance(sockaddr, (tuple, list)) else sockaddr
    remember(host, ip, now)
    return ip


def arm_timeout(socket_mod, sock=None, seconds=None):
    """待ちは 2〜3 秒。8 秒には届かせない。"""
    sec = SOCKET_TIMEOUT_SEC if seconds is None else seconds
    try:
        sec = float(sec)
    except Exception:
        sec = float(SOCKET_TIMEOUT_SEC)
    if sec > 3:
        sec = 3
    if sec < 2:
        sec = 2
    try:
        socket_mod.setdefaulttimeout(sec)
    except Exception:
        pass
    if sock is not None:
        try:
            sock.settimeout(sec)
        except Exception:
            pass
    return sec


def close_socket(sock):
    """成否にかかわらず閉じる。"""
    if sock is None:
        return
    try:
        sock.close()
    except Exception:
        pass


def collect():
    """閉じたあとのソケットを捨てる。"""
    try:
        import gc

        gc.collect()
    except Exception:
        pass


def clear_dns():
    """テスト用。実機の通常ループでは呼ばない。"""
    _dns.clear()
