"""
連続チャタリングと張り付きで、センサー連動のリレーを一時止める。

デバウンス時間は変えない。呼び出し側が、
デバウンスで捨てた揺れと、いまのレベルを渡す。
10分に5回で退避し、15分静かなら戻す。
15秒の張り付きは、入力が戻った時点で解く。
戻ったあとの立上りは、リレーも通知も止めておかない。
外部の天気APIは使わない。
"""

WINDOW_MS = 10 * 60 * 1000
CHATTER_COUNT = 5
STUCK_MS = 15 * 1000
RECOVER_MS = 15 * 60 * 1000
PROTECT_PATH = "/api/home/v1/chatter-protect"


def _diff(now_ms, then_ms):
    """経過ミリ秒。実機は ticks_diff、ホストは引き算。"""
    try:
        import time

        return int(time.ticks_diff(int(now_ms), int(then_ms)))
    except Exception:
        return int(now_ms) - int(then_ms)


def remember_unstable(owner, channel, now_ms, prev, active, since_ms, need_ms):
    """安定値と違う候補が、デバウンス未満で消えたときに覚える。"""
    try:
        if bool(active) == bool(prev):
            return False
        if _diff(now_ms, since_ms) >= int(need_ms):
            return False
    except Exception:
        return False
    book = getattr(owner, "chatter_abort", None)
    if book is None:
        book = {}
        try:
            owner.chatter_abort = book
        except Exception:
            return False
    book[int(channel)] = int(now_ms)
    return True


class ChatterGuard:
    """DI ごとの退避。リレーを書くのは呼び出し側。"""

    def __init__(self):
        self._level = {}
        self._high_since = {}
        self._chatters = {}
        self._retreat = {}
        self._last_fault = {}
        self._pending = []

    def note_level(self, di, now_ms, active):
        """検知が 15 秒続いたら張り付きで退避する。

        active は正規化後の is_triggered。
        呼び出し側が接点を見てから渡す。
        正常待機が続いても退避には入らない。
        """
        ch = int(di)
        now_ms = int(now_ms)
        active = bool(active)
        self._level[ch] = active
        if active:
            if self._high_since.get(ch) is None:
                self._high_since[ch] = now_ms
            elif _diff(now_ms, self._high_since[ch]) >= STUCK_MS:
                self._enter(ch, now_ms, "stuck")
        else:
            self._high_since[ch] = None
        self._recover(ch, now_ms)

    def note_abort(self, di, now_ms):
        """デバウンスで捨てた揺れを 1 回として数える。"""
        ch = int(di)
        now_ms = int(now_ms)
        rows = []
        for at in self._chatters.get(ch, []):
            gap = _diff(now_ms, at)
            if 0 <= gap < WINDOW_MS:
                rows.append(at)
        rows.append(now_ms)
        self._chatters[ch] = rows
        self._last_fault[ch] = now_ms
        if len(rows) >= CHATTER_COUNT:
            self._enter(ch, now_ms, "chatter")
        self._recover(ch, now_ms)

    def drain_aborts(self, owner, now_ms=None):
        """デバウンサが覚えた揺れを、このガードへ移す。"""
        book = getattr(owner, "chatter_abort", None)
        if not book:
            return
        for ch, at in list(book.items()):
            stamp = int(now_ms if at is None else at)
            self.note_abort(ch, stamp)
        book.clear()

    def relays_paused(self, di=None):
        """退避中はセンサー連動のリレーを出さない。"""
        if not self._retreat:
            return False
        if di is None:
            return True
        return int(di) in self._retreat

    def take_events(self):
        out = self._pending
        self._pending = []
        return out

    def restore_events(self, events):
        if not events:
            return
        self._pending = list(events) + list(self._pending)

    def _enter(self, ch, now_ms, reason):
        self._last_fault[ch] = int(now_ms)
        if ch in self._retreat:
            return
        self._retreat[ch] = {
            "reason": reason,
            "since": int(now_ms),
        }
        self._pending.append(
            {"di": ch, "phase": "enter", "reason": reason}
        )

    def _stuck_now(self, ch, now_ms):
        if not self._level.get(ch):
            return False
        since = self._high_since.get(ch)
        if since is None:
            return False
        return _diff(now_ms, since) >= STUCK_MS

    def _clear_retreat(self, ch):
        """退避を1回だけ解く。理由は通知に残す。"""
        reason = self._retreat[ch]["reason"]
        del self._retreat[ch]
        self._chatters[ch] = []
        self._last_fault.pop(ch, None)
        self._pending.append(
            {"di": ch, "phase": "clear", "reason": reason}
        )

    def _recover(self, ch, now_ms):
        if ch not in self._retreat:
            return
        if self._stuck_now(ch, now_ms):
            self._last_fault[ch] = int(now_ms)
            return
        # 張り付きは、入力が戻った瞬間に解く。
        # 15分待つと、試験中の再検知まで消える。
        reason = self._retreat[ch]["reason"]
        if reason == "stuck":
            self._clear_retreat(ch)
            return
        last = self._last_fault.get(ch, self._retreat[ch]["since"])
        if _diff(now_ms, last) < RECOVER_MS:
            return
        self._clear_retreat(ch)


def contact_kind(raw):
    """NC と B を B接点、それ以外を A接点にする。"""
    text = str(raw or "NO").strip().upper()
    if text in ("NC", "B", "B接点"):
        return "NC"
    return "NO"


def is_triggered(raw_on, contact="NO"):
    """基板LEDの生値を、検知中かどうかに揃える。

    A接点（NO）は点灯を検知にし、
    消灯は正常待機のまま残す。
    B接点（NC）は消灯を検知にし、
    点灯は正常待機のまま残す。
    未指定の接点は A接点（NO）である。
    """
    led = bool(raw_on)
    if contact_kind(contact) == "NC":
        return not led
    return led


def event_payload(site_id, device_id, sensor_name, event):
    """サーバーへ渡す保護イベント。顧客Pushはサーバーが止める。"""
    return {
        "siteId": site_id,
        "deviceId": device_id,
        "di": int(event.get("di") or 0),
        "sensorName": sensor_name or "",
        "phase": event.get("phase") or "",
        "reason": event.get("reason") or "",
    }
