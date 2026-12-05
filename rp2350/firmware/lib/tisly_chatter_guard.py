"""
連続チャタリングと張り付きで、
センサー連動のリレーを一時止める。

起動から15秒は電源ノイズを数えない。
1回目は5分、30分以内の再発は15分、
その次は60分で戻す。再検知では延ばさない。
復帰後30分静かなら段階を0に戻す。
張り付きは、入力が戻ればすぐ解く。
戻ったあとの立上りは、リレーも通知も
止めておかない。デバウンス時間は変えない。
外部の天気APIは使わない。
"""

WINDOW_MS = 10 * 60 * 1000
CHATTER_COUNT = 5
STUCK_MS = 15 * 1000
BOOT_MASK_MS = 15 * 1000
STAGE_RESET_MS = 30 * 60 * 1000
STAGE_HOLD_MS = (
    0,
    5 * 60 * 1000,
    15 * 60 * 1000,
    60 * 60 * 1000,
)
# 旧テストと呼び出し向け。1段目の停止。
RECOVER_MS = STAGE_HOLD_MS[1]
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

    def __init__(self, boot_ms=None):
        # None は最初の時刻を起動にする。
        # テストは起動済みの時刻を渡す。
        self._boot_ms = None if boot_ms is None else int(boot_ms)
        self._mask_open = False
        self._after = {}
        self._level = {}
        self._high_since = {}
        self._chatters = {}
        self._retreat = {}
        self._pending = []
        self._stage = {}
        self._cleared_at = {}

    def _masked(self, now_ms):
        """起動15秒は接点の立上りを無視する。"""
        if self._mask_open:
            return False
        if self._boot_ms is None:
            self._boot_ms = int(now_ms)
        if _diff(now_ms, self._boot_ms) < BOOT_MASK_MS:
            return True
        self._mask_open = True
        return False

    def note_level(self, di, now_ms, active):
        """検知が 15 秒続いたら張り付きで退避する。

        active は正規化後の is_triggered。
        呼び出し側が接点を見てから渡す。
        正常待機が続いても退避には入らない。
        マスク中のレベルは基準にしない。
        """
        ch = int(di)
        now_ms = int(now_ms)
        active = bool(active)
        if self._masked(now_ms):
            self._level[ch] = active
            self._high_since[ch] = None
            self._after.pop(ch, None)
            return
        if not self._after.get(ch):
            # 15秒時点の状態を、監視の基準にする。
            self._after[ch] = True
            self._level[ch] = active
            self._high_since[ch] = now_ms if active else None
            self._chatters[ch] = []
            self._recover(ch, now_ms)
            return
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
        if self._masked(now_ms):
            return
        # 停止中の再検知では、復帰時刻を延ばさない。
        if ch in self._retreat:
            return
        rows = []
        for at in self._chatters.get(ch, []):
            gap = _diff(now_ms, at)
            if 0 <= gap < WINDOW_MS:
                rows.append(at)
        rows.append(now_ms)
        self._chatters[ch] = rows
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

    def stage_of(self, di):
        """いまの段階。未発動は 0。"""
        ch = int(di)
        row = self._retreat.get(ch)
        if row:
            return int(row.get("stage") or 1)
        return int(self._stage.get(ch) or 0)

    def take_events(self):
        out = self._pending
        self._pending = []
        return out

    def restore_events(self, events):
        if not events:
            return
        self._pending = list(events) + list(self._pending)

    def _next_stage(self, ch, now_ms):
        """30分以内の再発だけ、次の段階へ進める。"""
        stage = int(self._stage.get(ch) or 0)
        cleared = self._cleared_at.get(ch)
        if cleared is None or _diff(now_ms, cleared) >= STAGE_RESET_MS:
            return 1
        nxt = stage + 1 if stage else 1
        if nxt > 3:
            return 3
        return nxt

    def _enter(self, ch, now_ms, reason):
        if ch in self._retreat:
            return
        stage = self._next_stage(ch, now_ms)
        hold = STAGE_HOLD_MS[stage]
        self._stage[ch] = stage
        self._retreat[ch] = {
            "reason": reason,
            "since": int(now_ms),
            "stage": stage,
            "hold": hold,
        }
        self._pending.append(
            {
                "di": ch,
                "phase": "enter",
                "reason": reason,
                "stage": stage,
            }
        )

    def _stuck_now(self, ch, now_ms):
        if not self._level.get(ch):
            return False
        since = self._high_since.get(ch)
        if since is None:
            return False
        return _diff(now_ms, since) >= STUCK_MS

    def _clear_retreat(self, ch, now_ms):
        """退避を1回だけ解く。段階は30分残す。"""
        row = self._retreat[ch]
        reason = row["reason"]
        stage = int(row.get("stage") or 1)
        del self._retreat[ch]
        self._chatters[ch] = []
        self._stage[ch] = stage
        self._cleared_at[ch] = int(now_ms)
        if self._level.get(ch):
            self._high_since[ch] = int(now_ms)
        self._pending.append(
            {
                "di": ch,
                "phase": "clear",
                "reason": reason,
                "stage": stage,
            }
        )

    def _maybe_reset(self, ch, now_ms):
        """復帰後30分静かなら、段階を0に戻す。"""
        if ch in self._retreat:
            return
        cleared = self._cleared_at.get(ch)
        if cleared is None:
            return
        if _diff(now_ms, cleared) < STAGE_RESET_MS:
            return
        self._stage[ch] = 0
        self._cleared_at.pop(ch, None)

    def _recover(self, ch, now_ms):
        self._maybe_reset(ch, now_ms)
        if ch not in self._retreat:
            return
        row = self._retreat[ch]
        # 張り付きは、入力が戻った瞬間に解く。
        # 試験中の再検知まで消えないようにする。
        if row.get("reason") == "stuck" and not self._level.get(ch):
            self._clear_retreat(ch, now_ms)
            return
        hold = int(row.get("hold") or STAGE_HOLD_MS[1])
        if _diff(now_ms, row["since"]) < hold:
            return
        self._clear_retreat(ch, now_ms)


def contact_kind(raw):
    """未指定と空欄は、断線検知の B接点（NC）。

    明示した NO と A接点だけを A接点にする。
    不明な文字も、暗黙の A接点にはしない。
    """
    if raw is None:
        return "NC"
    text = str(raw).strip().upper()
    if text in ("", "NC", "B", "B接点"):
        return "NC"
    if text in ("NO", "A", "A接点"):
        return "NO"
    return "NC"


def is_triggered(raw_on, contact="NC"):
    """基板LEDの生値を、検知中かどうかに揃える。

    B接点（NC）は点灯を正常待機にし、
    消灯を反応と断線の検知にする。
    A接点（NO）は消灯を正常待機にし、
    点灯を検知にする。未指定は B接点。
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
        "stage": int(event.get("stage") or 0),
    }
