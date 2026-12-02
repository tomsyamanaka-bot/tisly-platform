"""
豊島邸 Security 制御 — 母屋 / はなれ

DI1/DI2 立上りを 100ms デバウンスで確定し、
遠近2段階のライト／フラッシュと
VPS イベント送信を行う。

24 時間常時通知。ライト点灯は 18:00〜06:00（日跨ぎ）のみ。
日中は通知のみ（ライト・フラッシュ省略）。
昼夜は VPS が渡す JST の分を正とする。
実機 RTC が UTC のまま、または現地時刻へ +9 時間を重ねても、
日中にリレーを出さない。
夜間は force_relay_test を無視してライト連動する。
日中だけ force_relay_test でテスト点灯する。
警戒 OFF と一時停止中はライトもフラッシュも出さない。
母屋 2STEP: 遠は DO1 常時点灯。近（遠のあと）は DO1+DO2 常時点灯。
威嚇点滅: 遠は DO1 点滅。近（遠のあと）は DO1+DO2 点滅。
DIRECT: 遠も近（遠のあと）も DO1+DO2 常時点灯。
DO1 と DO2 の維持はスライダー秒。DO3 はフラッシュ秒。
SILENT: 昼夜ともライトとフラッシュは出さない。
遠が無く近だけ: 通知のみ以外は DO1+DO2 を点灯維持秒だけ点灯。フラッシュは出さない。

付帯: チップ内蔵温度（CORE_TEMP / ADC4） /
5分 heartbeat / 物理 WDT 8 秒
（main_toyoshima.py から利用）
"""

import time

try:
    from lib.tisly_chatter_guard import ChatterGuard
    from lib.tisly_chatter_guard import contact_kind
    from lib.tisly_chatter_guard import is_triggered
except ImportError:
    ChatterGuard = None

    def contact_kind(raw):
        text = str(raw or "NO").strip().upper()
        if text in ("NC", "B", "B接点"):
            return "NC"
        return "NO"

    def is_triggered(raw_on, contact="NO"):
        led = bool(raw_on)
        if contact_kind(contact) == "NC":
            return not led
        return led

try:
    import uasyncio as asyncio
except ImportError:
    import asyncio

def _coerce_bool(value):
    """"false" や "0" を OFF とみなす。空文字も OFF。"""
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes", "on")
    return bool(value)


# ホスト検証用。実機 uasyncio は sleep_ms を持つ
if not hasattr(asyncio, "sleep_ms"):

    async def _host_sleep_ms(ms):
        await asyncio.sleep(max(0, int(ms)) / 1000.0)

    asyncio.sleep_ms = _host_sleep_ms

# ── 豊島邸 物件識別子（VPS / 実機共通） ──
TENANT_ID = "TOYOSHIMA001"
SITE_ID = "SEC-JP-TOYOSHIMA-001"
HOME_SITE_ID = "HOME-JP-TOYOSHIMA"
API_TOYOSHIMA_BASE = "/api/home/v1/toyoshima"

# デバウンス（ms）— VPS TOYOSHIMA_DI_DEBOUNCE_MS_V1 と同期
DI_DEBOUNCE_MS = 100
# パトライト点滅周期（ms）
PATLITE_BLINK_MS = 500
# 既定出力維持（ms）
DEFAULT_OUTPUT_MS = 45_000
# フラッシュ既定維持（ms）
DEFAULT_FLASH_MS = 15_000
# 至近の点灯が終わったあとの再検知無視（ms）
NEAR_RETRIGGER_COOLDOWN_MS = 5_000
# 外周検知から至近までの段階侵入窓（ms）
DEFAULT_PERIMETER_MS = 120_000
# 遠近モード既定（クラウド同期）
DEFAULT_SECURITY_MODE = "2STEP"
# 威嚇点滅モード ID（PWA value と同一・大文字化しない）
SECURITY_MODE_BLINK = "two_stage_blink"
# 夜間スケジュール既定（JST）
DEFAULT_LIGHT_START = "18:00"
DEFAULT_LIGHT_END = "06:00"
# ntptime.settime() は RTC を UTC のままにする。
# 昼夜判定は毎回 time.time() + 32400（9時間）で JST にする。
# 32400 は RTC へ書き戻さない。書き戻すと次の判定で 18 時間ずれる。
JST_OFFSET_SEC = 32400


def jst_hms(utc_sec):
    """UTC 秒を日本時間の時・分・秒にする。

    settime の直後も、5分後の再同期の後も、
    足すのは 32400 秒だけにする。
    gmtime はタイムゾーンを重ねない。
    localtime は PC 上でさらに 9 時間進む。
    足した秒は基板の時計へ書き戻さない。
    """
    try:
        sec = int(utc_sec)
    except Exception:
        sec = 0
    if sec < 0:
        sec = 0
    shifted = sec + JST_OFFSET_SEC
    gm = getattr(time, "gmtime", None)
    if gm is not None:
        try:
            wall = gm(shifted)
            return int(wall[3]), int(wall[4]), int(wall[5])
        except Exception:
            pass
    minute_of_day = (shifted // 60) % (24 * 60)
    return minute_of_day // 60, minute_of_day % 60, shifted % 60
# 5 分 heartbeat — VPS と同期
HEARTBEAT_INTERVAL_SEC = 300
# HTTP失敗時の再試行（最大3回）
HEARTBEAT_RETRY_MAX = 3
# 再試行の間隔（秒）
HEARTBEAT_RETRY_WAIT_SEC = 10
# 物理 WDT タイムアウト（ms）
WDT_TIMEOUT_MS = 8000
# 盤内過熱しきい値（℃）
BOARD_TEMP_OVERHEAT_C = 60.0
# 冷却ファン ON（℃）— 空き RO8
BOARD_TEMP_FAN_ON_C = 45.0
# 冷却ファン OFF（℃）— ヒステリシス
BOARD_TEMP_FAN_OFF_C = 40.0
# 冷却ファン出力（RO8 / GPIO24）
# 照明 DO1〜DO3・解錠 CH1 は使わない
FAN_CH = 8
# ロジック版（OTA カード / heartbeat が参照）
FIRMWARE_LOGIC_VERSION = "1.2.87"
# リレー CH → GPIO（Waveshare RO1〜RO8 = GPIO17〜24）
# 実際の machine.Pin 生成は main.py の BOARD_CH_GPIO。
# ここは参照用の正の写しで、ズレ検知テストが参照する。
BOARD_CH_GPIO = {1: 17, 2: 18, 3: 19, 4: 20, 5: 21, 6: 22, 7: 23, 8: 24}


def _mono_ms():
    """実機は ticks_ms。ホストは単調時計で、壁時計の凍結に巻き込まれない。"""
    ticks = getattr(time, "ticks_ms", None)
    if ticks:
        return int(ticks())
    mono = getattr(time, "monotonic", None)
    if mono:
        return int(mono() * 1000)
    return int(time.time() * 1000)


def _mono_diff(later, earlier):
    diff = getattr(time, "ticks_diff", None)
    if diff:
        return int(diff(later, earlier))
    return int(later) - int(earlier)


def _parse_hm(value, fallback):
    """HH:MM を (hour, minute) に変換。"""
    raw = str(value or "").strip()
    parts = raw.split(":")
    if len(parts) != 2:
        raw = fallback
        parts = raw.split(":")
    try:
        h = int(parts[0])
        m = int(parts[1])
    except Exception:
        return 18, 0
    if h < 0 or h > 23 or m < 0 or m > 59:
        return 18, 0
    return h, m


def _hm_to_minutes(h, m):
    return h * 60 + m


# 母屋の遠近ビーム。はなれ DI1/DI2 も同じ読み。
# はなれは未設置。板橋の A接点はここを使わない。
TOYOSHIMA_NC_CHANNELS = (1, 2)


def di_is_triggered(raw_on, di, table=None):
    """豊島邸の LED 生値を、検知かどうかに変換する。

    DI1 と DI2 の初期値は B接点（NC）。
    config の DI_CONTACT があればそれを優先する。
    指定の無い端子は A接点（NO）のまま残す。
    """
    kind = "NO"
    try:
        n = int(di)
    except Exception:
        n = 0
    if n in TOYOSHIMA_NC_CHANNELS:
        kind = "NC"
    if isinstance(table, dict):
        raw = table.get(n, table.get(str(n)))
        if raw:
            kind = contact_kind(raw)
    return is_triggered(raw_on, kind)


def release_boot_latch(states, active_fn):
    """起動時に検知中の DI を、次周回の立上りにする。

    渡す真偽は正規化後の検知状態。
    B接点の LED 点灯は正常待機なので、
    ここで立上りにはしない。
    非検知の基準はそのまま残す。
    """
    released = []
    if not isinstance(states, dict):
        return released
    for key in list(states.keys()):
        try:
            di = int(key)
        except Exception:
            continue
        try:
            active = bool(active_fn(di))
        except Exception:
            continue
        if not active:
            continue
        states[str(key)] = "off"
        released.append(di)
    return released


def _canon_security_mode(raw):
    """2STEP / DIRECT / SILENT は大文字。威嚇点滅は two_stage_blink。"""
    text = str(raw or "").strip()
    if not text:
        return ""
    upper = text.upper()
    if upper in ("2STEP", "DIRECT", "SILENT"):
        return upper
    if upper == "TWO_STAGE_BLINK":
        return SECURITY_MODE_BLINK
    return ""


class ToyoshimaBaseController:
    """DI デバウンス + スケジュール判定の共通基盤。"""

    def __init__(self, set_ch, send_event=None):
        self._set_ch = set_ch
        self._send_event = send_event
        self.chatter = ChatterGuard() if ChatterGuard else None
        self._di_confirm_ms = DI_DEBOUNCE_MS
        self._debounce_di1_ms = DI_DEBOUNCE_MS
        self._debounce_di2_ms = DI_DEBOUNCE_MS
        self._debounce_beam_ms = DI_DEBOUNCE_MS
        self._di_confirmed = {}
        self._confirm_gen = {}
        self._event_acked = {}
        self._get_di = None
        self._light_start = DEFAULT_LIGHT_START
        self._light_end = DEFAULT_LIGHT_END
        self._security_paused = False
        self._guard_mode = "scheduled"
        self._output_ms = DEFAULT_OUTPUT_MS
        self._flash_ms = DEFAULT_FLASH_MS
        self._flash_enabled = True
        self._force_relay_test = False
        self._security_mode = DEFAULT_SECURITY_MODE
        self._vps_jst_minutes = 0
        self._vps_jst_ticks = 0
        self._vps_jst_valid = False
        # NTP 成功後は time.time() を UTC とみなし、判定のたびに +32400 する。
        self._ntp_utc_ready = False
        self._active_tasks = []
        self._manual_task = None
        self._far_seen_ms = None
        self._perimeter_ms = DEFAULT_PERIMETER_MS

    def set_di_reader(self, get_di):
        """DI 状態 callable(di) -> 'on'|'off'。"""
        self._get_di = get_di

    def apply_rules(self, rules):
        """VPS ルール JSON を反映。"""
        if not rules or not isinstance(rules, dict):
            return False
        self._sync_vps_clock(rules)
        mode = str(rules.get("guardMode", "scheduled"))
        if mode in ("always", "night_only", "scheduled", "off"):
            self._guard_mode = mode
        self._light_start = str(
            rules.get("light_start", rules.get("scheduleStart", DEFAULT_LIGHT_START))
        )
        self._light_end = str(
            rules.get("light_end", rules.get("scheduleEnd", DEFAULT_LIGHT_END))
        )
        self._security_paused = bool(rules.get("securityPaused", False))
        confirm = int(rules.get("diConfirmMs", DI_DEBOUNCE_MS))
        if 20 <= confirm <= 500:
            self._di_confirm_ms = confirm
        d1 = int(rules.get("debounceDi1Ms", confirm))
        if 20 <= d1 <= 500:
            self._debounce_di1_ms = d1
        else:
            self._debounce_di1_ms = self._di_confirm_ms
        d2 = int(rules.get("debounceDi2Ms", confirm))
        if 20 <= d2 <= 500:
            self._debounce_di2_ms = d2
        else:
            self._debounce_di2_ms = self._di_confirm_ms
        beam = int(rules.get("debounceBeamMs", confirm))
        if 20 <= beam <= 500:
            self._debounce_beam_ms = beam
        else:
            self._debounce_beam_ms = self._di_confirm_ms
        # 遠近モード（2STEP / DIRECT / SILENT / two_stage_blink）
        prev_mode = str(getattr(self, "_security_mode", ""))
        mode = _canon_security_mode(
            rules.get("security_mode", rules.get("securityMode", ""))
        )
        if mode:
            self._security_mode = mode
        if (
            prev_mode == SECURITY_MODE_BLINK
            and str(getattr(self, "_security_mode", "")) != SECURITY_MODE_BLINK
        ):
            stop = getattr(self, "_blink_force_idle", None)
            if stop:
                try:
                    stop()
                except Exception:
                    pass
        # light_schedule: {"start","end"} も受け取る
        sched = rules.get("light_schedule")
        if isinstance(sched, dict):
            if sched.get("start"):
                self._light_start = str(sched.get("start"))
            if sched.get("end"):
                self._light_end = str(sched.get("end"))
        # スライダー秒があるあいだは、古い di1DurationMs で上書きしない
        light_sec = rules.get("light_duration_sec")
        if light_sec is None:
            light_sec = rules.get("lighting_duration_sec")
        if light_sec is None:
            light_sec = rules.get("lightingDurationSec")
        if light_sec is None:
            try:
                legacy_ms = int(rules.get("di1DurationMs", 0) or 0)
            except Exception:
                legacy_ms = 0
            if 5000 <= legacy_ms <= 180000:
                self._output_ms = legacy_ms
        else:
            self._output_ms = self._normalize_duration_ms(
                light_sec, self._output_ms
            )
        # フラッシュ維持秒
        flash_sec = rules.get("flash_duration_sec")
        if flash_sec is None:
            flash_sec = rules.get("flashDurationSec")
        if flash_sec is not None:
            self._flash_ms = self._normalize_duration_ms(
                flash_sec, self._flash_ms
            )
        if "flash_enabled" in rules:
            self._flash_enabled = bool(rules.get("flash_enabled"))
        elif "flashEnabled" in rules:
            self._flash_enabled = bool(rules.get("flashEnabled"))
        peri = rules.get("perimeterFlagMs")
        if peri is None:
            peri = rules.get("perimeter_flag_ms")
        if peri is None and rules.get("perimeterTimeoutSec") is not None:
            try:
                peri = int(rules.get("perimeterTimeoutSec")) * 1000
            except Exception:
                peri = None
        if peri is None and rules.get("perimeter_timeout_sec") is not None:
            try:
                peri = int(rules.get("perimeter_timeout_sec")) * 1000
            except Exception:
                peri = None
        if peri is not None:
            try:
                peri_ms = int(peri)
                if 1000 <= peri_ms <= 600_000:
                    self._perimeter_ms = peri_ms
            except Exception:
                pass
        # テスト時は昼間でもリレーを動かす
        if "force_relay_test" in rules:
            self._force_relay_test = _coerce_bool(rules.get("force_relay_test"))
        elif "forceRelayTest" in rules:
            self._force_relay_test = _coerce_bool(rules.get("forceRelayTest"))
        return True

    def log(self, msg):
        line = "[豊島邸 security] {}".format(msg)
        try:
            print(line)
        except Exception:
            try:
                print(line.encode("ascii", "replace").decode("ascii"))
            except Exception:
                pass

    def sync_ntp_clock(self, kick=None):
        """NTP で RTC を UTC にする。失敗しても点灯ループは止めない。

        settime() の直後に time.time() + 32400 を読み、JST として確定する。
        9 時間は RTC へ足さない。待ちは 2 秒。
        判定側が毎回 +32400 するので UTC へ戻らない。
        """
        def _feed():
            if kick is None:
                return
            try:
                kick()
            except Exception:
                pass

        _feed()
        try:
            import ntptime
        except Exception:
            _feed()
            return False
        try:
            try:
                ntptime.timeout = 2
            except Exception:
                pass
            try:
                import socket

                socket.setdefaulttimeout(2)
            except Exception:
                pass
            self._bind_ntp_host(ntptime)
            _feed()
            ntptime.settime()
            _feed()
            utc_sec = int(time.time())
        except Exception:
            _feed()
            return False
        # 再同期で settime しても UTC のまま。
        # ここで 32400 を時計へ足すと昼夜が反転する。
        hour, minute, _sec = jst_hms(utc_sec)
        self._ntp_utc_ready = True
        self._ntp_jst_minutes = (hour * 60 + minute) % (24 * 60)
        try:
            self.log(
                "NTP後JST {:02d}:{:02d}".format(hour, minute)
            )
        except Exception:
            pass
        return True

    def _bind_ntp_host(self, ntptime_mod):
        """実機だけ、名前を IP にしてから同期する。
        失敗しても settime は短い待ちで一度試す。
        """
        try:
            import sys

            impl = getattr(sys, "implementation", None)
            if not impl or getattr(impl, "name", "") != "micropython":
                return
        except Exception:
            return
        host = str(getattr(ntptime_mod, "host", "pool.ntp.org") or "")
        parts = host.split(".")
        if len(parts) == 4 and all(part.isdigit() for part in parts):
            return
        try:
            import socket
            import tisly_net_guard as guard

            ip = guard.resolve_host(
                host or "pool.ntp.org",
                123,
                lambda name, port: socket.getaddrinfo(
                    name, port, 0, socket.SOCK_DGRAM
                ),
            )
            if ip:
                ntptime_mod.host = ip
        except Exception:
            return

    def _jst_epoch_sec(self):
        """評価に使う秒。NTP の UTC へ必ず 32400 を足した JST。"""
        try:
            utc_sec = int(time.time())
        except Exception:
            utc_sec = 0
        if utc_sec < 0:
            utc_sec = 0
        return utc_sec + JST_OFFSET_SEC

    def _jst_minutes_from_clock(self):
        """時計から日本時間の分を作る。オフセットは一度だけ。"""
        try:
            utc_sec = int(time.time())
        except Exception:
            utc_sec = 0
        hour, minute, _sec = jst_hms(utc_sec)
        return (hour * 60 + minute) % (24 * 60)

    def _sync_vps_clock(self, rules):
        """VPS の JST 分を毎回同期する。RTC は上書きしない。"""
        if "jstMinutes" in rules or "jst_minutes" in rules:
            raw = rules.get("jstMinutes", rules.get("jst_minutes"))
            try:
                jm = int(raw)
            except Exception:
                jm = -1
            if 0 <= jm <= 1439:
                self._vps_jst_minutes = jm
                self._vps_jst_valid = True
                self._vps_jst_ticks = _mono_ms()

    def _jst_label(self):
        now = self._jst_minutes()
        return "{:02d}:{:02d}".format(now // 60, now % 60)

    def _jst_minutes(self):
        """点灯判定の分（0-1439）。必ず JST。

        NTP 同期後は毎回 time.time() + 32400。
        settime() が RTC を UTC に戻しても、ここで 9 時間を足し直す。
        再同期のたびに足すのは 1 回だけ。2 回目は足さない。
        NTP 前だけ、サーバーが渡した jstMinutes を正として経過分を足す。
        その値も無いときは time.time() を UTC とみなして +32400 する。
        昼間テストがオフで、この分が点灯帯の外ならリレーは出さない。
        """
        if getattr(self, "_ntp_utc_ready", False):
            return self._jst_minutes_from_clock()
        if getattr(self, "_vps_jst_valid", False):
            extra = 0
            try:
                elapsed = _mono_diff(
                    _mono_ms(), int(getattr(self, "_vps_jst_ticks", 0))
                )
                if elapsed < 0:
                    elapsed = 0
                extra = int(elapsed) // 60000
            except Exception:
                extra = 0
            base = int(getattr(self, "_vps_jst_minutes", 0))
            return (base + extra) % (24 * 60)
        return self._jst_minutes_from_clock()

    def _is_in_light_schedule(self):
        """防犯ライト点灯時間帯（日跨ぎ対応）。"""
        sh, sm = _parse_hm(self._light_start, DEFAULT_LIGHT_START)
        eh, em = _parse_hm(self._light_end, DEFAULT_LIGHT_END)
        now = self._jst_minutes()
        start = _hm_to_minutes(sh, sm)
        end = _hm_to_minutes(eh, em)
        if start == end:
            return True
        if start < end:
            return now >= start and now < end
        return now >= start or now < end

    def _is_armed_now(self):
        """通知は 24h — OFF/一時停止以外。"""
        if self._security_paused:
            return False
        if self._guard_mode == "off":
            return False
        return True

    def _can_run_lights(self):
        """DO ライト点灯可否。
        夜間は昼間テストを無視して点灯する。
        日中だけ force_relay_test を見る。
        """
        if self._security_paused:
            return False
        if self._guard_mode == "off":
            return False
        if self._is_in_light_schedule():
            return True
        return bool(getattr(self, "_force_relay_test", False))

    def _daytime_relay_blocked(self):
        """日中かつテストスイッチOFFなら DO1〜DO3 を出さない。"""
        if self._is_in_light_schedule():
            return False
        return not bool(getattr(self, "_force_relay_test", False))

    def on_di_edge(self, di, prev_state, new_state):
        """ハードデバウンス後の立上りで即時リレー。
        追加の async 確認は HTTP ブロック中に欠落するため使わない。
        """
        if new_state == "on" and prev_state != "on":
            # 退避中も /event は送る。止めるのはリレーだけ。
            if self._chatter_blocks(di):
                self.log("DI{} retreat relays held".format(di))
            if self._event_acked.get(di):
                self.log("DI{} already notified this hold".format(di))
                return
            gen = self._confirm_gen.get(di, 0) + 1
            self._confirm_gen[di] = gen
            self._di_confirmed[di] = True
            self.log("DI{} rising fire".format(di))
            self._fire_di(di)
        elif new_state != "on":
            self._confirm_gen[di] = self._confirm_gen.get(di, 0) + 1
            self._di_confirmed[di] = False
            self._event_acked[di] = False

    def _chatter_blocks(self, di=None):
        guard = getattr(self, "chatter", None)
        if guard is None:
            return False
        try:
            return bool(guard.relays_paused(di))
        except Exception:
            return False

    def note_chatter_level(self, di, now_ms, active):
        """張り付きへ渡すのは検知状態だけ。

        active は正規化後の is_triggered。
        基板LEDの生値は、呼び出し側で
        接点を見てから渡す。デバウンスは変えない。
        """
        guard = getattr(self, "chatter", None)
        if guard is None:
            return
        try:
            on = active == "on" or active is True
            guard.note_level(di, now_ms, on)
        except Exception:
            pass

    def _note_chatter_abort(self, di, now_ms=None):
        guard = getattr(self, "chatter", None)
        if guard is None:
            return
        try:
            stamp = time.ticks_ms() if now_ms is None else int(now_ms)
        except Exception:
            stamp = 0 if now_ms is None else int(now_ms)
        try:
            guard.note_abort(di, stamp)
        except Exception:
            pass

    def chatter_sensor_name(self, di, building="main"):
        if building == "detached":
            if int(di) == 1:
                return "道路側センサー"
            if int(di) == 2:
                return "通路側センサー"
        if int(di) == 1:
            return "赤外線ビーム（遠）"
        if int(di) == 2:
            return "赤外線ビーム（近）"
        return "DI{}".format(di)

    def _debounce_ms_for_di(self, di):
        """DI 番号ごとのデバウンス ms。"""
        if di == 1:
            return getattr(self, "_debounce_di1_ms", self._di_confirm_ms)
        if di == 2:
            return getattr(self, "_debounce_di2_ms", self._di_confirm_ms)
        return getattr(self, "_debounce_beam_ms", self._di_confirm_ms)

    async def _confirm_rising(self, di, gen):
        ms = self._debounce_ms_for_di(di)
        await asyncio.sleep_ms(ms)
        if self._confirm_gen.get(di) != gen:
            return
        state = "on"
        if self._get_di:
            try:
                state = self._get_di(di)
            except Exception:
                state = "off"
        if state != "on":
            self.log("DI{} chatter aborted".format(di))
            self._note_chatter_abort(di)
            return
        if self._di_confirmed.get(di):
            return
        self._di_confirmed[di] = True
        self.log("DI{} confirmed {}ms".format(di, ms))
        self._fire_di(di)

    def _fire_di(self, di):
        raise NotImplementedError

    def _begin_output_seq(self):
        """点灯シーケンスを1本にする。古いタイマーは消灯しない。"""
        self._seq_gen = int(getattr(self, "_seq_gen", 0)) + 1
        tasks = list(getattr(self, "_seq_tasks", None) or [])
        self._seq_tasks = []
        for task in tasks:
            cancel = getattr(task, "cancel", None)
            if not cancel:
                continue
            try:
                cancel()
            except Exception:
                pass
        return self._seq_gen

    def _output_seq_current(self, gen):
        if gen is None:
            return True
        return getattr(self, "_seq_gen", None) == gen

    def _normalize_duration_ms(self, raw, fallback_ms):
        """45 は 45 秒。45000 は 45 秒のミリ秒。45ms としては使わない。"""
        try:
            n = int(raw)
        except Exception:
            n = 0
        if 5 <= n <= 180:
            return n * 1000
        if 1000 <= n <= 180000:
            return n
        try:
            fallback = int(fallback_ms or 0)
        except Exception:
            fallback = 0
        if 5 <= fallback <= 180:
            return fallback * 1000
        if fallback >= 1000:
            return fallback
        return DEFAULT_OUTPUT_MS

    def _hold_ms(self, duration_ms):
        """0 や壊れた値でも、最後に同期した点灯秒で消灯する。"""
        try:
            ms = int(duration_ms or 0)
        except Exception:
            ms = 0
        if ms < 1:
            ms = int(getattr(self, "_output_ms", DEFAULT_OUTPUT_MS) or DEFAULT_OUTPUT_MS)
        if ms < 1:
            ms = DEFAULT_OUTPUT_MS
        return ms

    def _light_hold_ms(self):
        """DO1とDO2の点灯と点滅は、スライダーの維持秒だけで終える。"""
        return self._hold_ms(getattr(self, "_output_ms", DEFAULT_OUTPUT_MS))

    def _flash_hold_ms(self):
        """フラッシュ点灯秒はDO3だけ。防犯ライトの維持秒とは混ぜない。"""
        return self._hold_ms(getattr(self, "_flash_ms", DEFAULT_FLASH_MS))

    def _safe_off(self, channel):
        try:
            self._set_ch(channel, False)
            self.log("relay CH{} LOW".format(channel))
        except Exception as exc:
            self.log("auto-off fail CH{}: {}".format(channel, exc))

    async def _drive_steady(self, channel, duration_ms):
        """指定ミリ秒後に消す。キャンセルではピンを落とさない。"""
        gen = getattr(self, "_seq_gen", None)
        ms = self._hold_ms(duration_ms)
        self._set_ch(channel, True)
        self.log("relay CH{} HIGH {}ms".format(channel, ms))
        try:
            await asyncio.sleep_ms(ms)
        except asyncio.CancelledError:
            return
        except Exception as exc:
            self.log("auto-off err CH{}: {}".format(channel, exc))
        if self._output_seq_current(gen):
            self._safe_off(channel)

    async def _drive_blink(self, channel, duration_ms):
        """0.5 秒周期トグル点滅。世代が変わったらピンは触らない。"""
        gen = getattr(self, "_seq_gen", None)
        ms = self._hold_ms(duration_ms)
        end_ms = _mono_ms() + ms
        ch_on = False
        try:
            while True:
                if not self._output_seq_current(gen):
                    return
                left = _mono_diff(end_ms, _mono_ms())
                if left <= 0:
                    break
                ch_on = not ch_on
                self._set_ch(channel, ch_on)
                step = PATLITE_BLINK_MS if left > PATLITE_BLINK_MS else left
                await asyncio.sleep_ms(step)
        except asyncio.CancelledError:
            return
        except Exception as exc:
            self.log("blink off err CH{}: {}".format(channel, exc))
        if self._output_seq_current(gen):
            self._safe_off(channel)

    def mark_event_acked(self, di):
        """送信成功後にフラグを立て、物理OFFまで再送しない。"""
        self._event_acked[di] = True

    def clear_event_ack(self, di):
        """物理OFFで再検知を許可する。"""
        self._event_acked[di] = False

    def _invoke_send_event(self, building, di, message):
        """VPS へ /event を投げる。例外は必ず握る。"""
        if not self._send_event:
            return
        if self._event_acked.get(di):
            self.log("event skip already acked DI{}".format(di))
            return
        try:
            result = self._send_event(building, di, message)
            if result is False:
                return
            self.mark_event_acked(di)
        except Exception as exc:
            try:
                self.log("event err: {}".format(exc))
            except Exception:
                pass

    async def _notify_vps_async(self, building, di, message):
        """非同期再送。例外でメインループを殺さない。"""
        try:
            if self._event_acked.get(di):
                return
            self._invoke_send_event(building, di, message)
        except Exception as exc:
            try:
                self.log("event async err: {}".format(exc))
            except Exception:
                pass

    def _notify_vps(self, building, di, message):
        """GPIO後に必ず1回同期送信する。
        create_task は失敗時の再送だけ。タスク落ちでも送る。
        """
        try:
            self.log(message)
        except Exception:
            pass
        try:
            self._invoke_send_event(building, di, message)
        except Exception as exc:
            try:
                self.log("event sync err: {}".format(exc))
            except Exception:
                pass
        if self._event_acked.get(di):
            return
        try:
            asyncio.create_task(
                self._notify_vps_async(building, di, message)
            )
        except Exception as exc:
            try:
                self.log("event task err: {}".format(exc))
            except Exception:
                pass

    def _bulk_do_channels(self):
        """一括点灯の対象 CH。"""
        return (1,)

    def _flash_do_channel(self):
        """フラッシュ／パトライト CH。"""
        return 3

    def _cancel_manual(self):
        """直前の手動タスクを止める。世代を進めて古い finally が消さない。"""
        self._manual_token = int(getattr(self, "_manual_token", 0)) + 1
        task = getattr(self, "_manual_task", None)
        self._manual_task = None
        if not task:
            return
        try:
            task.cancel()
        except Exception:
            pass

    def _abort_autonomous_outputs(self):
        """点灯・点滅タスクを止め、手動OFFのあとにピンを戻さない。"""
        self._seq_gen = int(getattr(self, "_seq_gen", 0)) + 1
        tasks = list(getattr(self, "_seq_tasks", None) or [])
        self._seq_tasks = []
        for task in tasks:
            cancel = getattr(task, "cancel", None)
            if not cancel:
                continue
            try:
                cancel()
            except Exception:
                pass
        self._cancel_manual()
        if hasattr(self, "_blink_gen"):
            self._blink_gen = int(self._blink_gen) + 1
            self._blink_hold_token = int(
                getattr(self, "_blink_hold_token", 0)
            ) + 1
            self._blink_holding = False
            self._blink_phase = "idle"
        self._near_lock_until_ms = None
        self._near_wait_low = False
        self._cancel_channel_holds()

    def _parse_pulse_command(self, cmd):
        """ch1_pulse_1000 形式を分解する。"""
        if "_pulse_" not in cmd:
            return None
        head, ms_s = cmd.split("_pulse_", 1)
        try:
            ms = int(ms_s)
        except Exception:
            return None
        ch_map = {
            "ch1": 1,
            "do1": 1,
            "light1": 1,
            "ch2": 2,
            "do2": 2,
            "light2": 2,
            "ch3": 3,
            "do3": 3,
            "flash": 3,
        }
        ch = ch_map.get(head)
        if ch is None:
            return None
        if ms < 100:
            ms = 100
        if ms > 180000:
            ms = 180000
        return ch, ms

    def _apply_command_light_ms(self, duration_ms):
        """クラウドの点灯ミリ秒を、この回のDO1とDO2へ使う。"""
        self._output_ms = self._normalize_duration_ms(
            duration_ms, self._output_ms
        )
        retarget = getattr(self, "_retarget_light_deadline", None)
        if retarget:
            try:
                retarget()
            except Exception:
                pass

    async def _hold_then_off(self, channels, duration_ms, token):
        """指定秒のあと対象 CH を落とす。失敗しても同じ世代なら消す。"""
        try:
            await asyncio.sleep_ms(self._hold_ms(duration_ms))
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self.log("manual off err: {}".format(exc))
        finally:
            if getattr(self, "_manual_token", None) == token:
                for ch in channels:
                    self._safe_off(ch)

    async def execute_manual_command(self, cmd, duration_ms=0):
        """PWA 手動命令。
        昼夜・警戒を完全バイパスする。
        """
        cmd = str(cmd or "").strip().lower()
        if not cmd:
            return False
        try:
            duration_ms = int(duration_ms or 0)
        except Exception:
            duration_ms = 0
        self.log("manual cmd bypass schedule: {}".format(cmd))
        self._cancel_manual()

        pulse = self._parse_pulse_command(cmd)
        if pulse:
            ch, ms = pulse
            self._set_ch(ch, True)
            self._manual_token = int(getattr(self, "_manual_token", 0)) + 1
            token = self._manual_token
            self._manual_task = asyncio.create_task(
                self._hold_then_off((ch,), ms, token)
            )
            return True

        on_map = {
            "do1_on": 1,
            "ch1_on": 1,
            "light1_on": 1,
            "do2_on": 2,
            "ch2_on": 2,
            "light2_on": 2,
            "do3_on": 3,
            "ch3_on": 3,
            "flash_on": 3,
        }
        off_map = {
            "do1_off": 1,
            "ch1_off": 1,
            "light1_off": 1,
            "do2_off": 2,
            "ch2_off": 2,
            "light2_off": 2,
            "do3_off": 3,
            "ch3_off": 3,
            "flash_off": 3,
        }
        if cmd in on_map:
            ch = on_map[cmd]
            self._set_ch(ch, True)
            if duration_ms > 0:
                self._manual_token = int(getattr(self, "_manual_token", 0)) + 1
                token = self._manual_token
                self._manual_task = asyncio.create_task(
                    self._hold_then_off((ch,), duration_ms, token)
                )
            return True
        if cmd in off_map:
            self._abort_autonomous_outputs()
            self._set_ch(off_map[cmd], False)
            return True

        if cmd in ("bulk_on", "light_all_on"):
            channels = self._bulk_do_channels()
            for ch in channels:
                self._set_ch(ch, True)
            if duration_ms > 0:
                self._manual_token = int(getattr(self, "_manual_token", 0)) + 1
                token = self._manual_token
                self._manual_task = asyncio.create_task(
                    self._hold_then_off(channels, duration_ms, token)
                )
            return True
        if cmd in ("bulk_off", "light_all_off"):
            self._abort_autonomous_outputs()
            idle = getattr(self, "_blink_force_idle", None)
            if idle:
                try:
                    idle()
                except Exception:
                    pass
            for ch in self._bulk_do_channels():
                self._set_ch(ch, False)
            return True

        if cmd in ("flash_test", "patlite_test"):
            flash_ch = self._flash_do_channel()
            ms = duration_ms if duration_ms > 0 else int(
                getattr(self, "_flash_ms", DEFAULT_FLASH_MS)
            )
            self._set_ch(flash_ch, True)
            self._manual_task = asyncio.create_task(
                self._drive_blink(flash_ch, ms)
            )
            return True

        if cmd in (
            "work_light",
            "near_alone",
            "worklight",
            "sensor_far",
            "di1_alarm",
            "sensor_near",
            "di2_alarm",
        ) and self._daytime_relay_blocked():
            self.log(
                "日中 — センサー命令のリレーを出さない jst={}".format(
                    self._jst_label()
                )
            )
            return True

        if cmd in ("work_light", "near_alone", "worklight"):
            self._apply_command_light_ms(duration_ms)
            begin = getattr(self, "_begin_alone_timed", None)
            if not begin:
                self.log("work_light unavailable")
                return False
            allowed = getattr(self, "_blink_outputs_allowed", None)
            if allowed and not allowed():
                self.log("work_light skipped")
                return True
            intrusion = getattr(self, "_near_is_intrusion", None)
            if intrusion and intrusion():
                phase = getattr(self, "_begin_phase", None)
                if phase:
                    phase("near")
                    return True
            begin()
            return True

        if cmd in ("sensor_far", "di1_alarm", "sensor_near", "di2_alarm"):
            di = 2 if cmd in ("sensor_near", "di2_alarm") else 1
            self._apply_command_light_ms(duration_ms)
            if (
                str(getattr(self, "_security_mode", "")) == SECURITY_MODE_BLINK
                and hasattr(self, "_pulse_two_stage_blink")
            ):
                self._pulse_two_stage_blink(di)
                return True
            blocked = getattr(self, "_near_retrigger_blocked", None)
            if di == 2 and blocked and blocked():
                self.log("sensor_near cooldown")
                return True
            if hasattr(self, "plan_main_response"):
                if di == getattr(self, "DI_BEAM_FAR", 1):
                    note = getattr(self, "note_perimeter_edge", None)
                    if note:
                        note(di)
                plan = self.plan_main_response(di)
                arm = getattr(self, "_arm_near_output_lock", None)
                if (
                    arm
                    and plan.get("mode") == "2STEP"
                    and di == 2
                    and plan.get("do1")
                ):
                    arm(plan)
                self._kick_relays_now(plan)
                if self._schedule_main_response(di):
                    return True
                return False
            self._fire_di(di)
            return True

        self.log("unknown manual cmd: {}".format(cmd))
        return False


class ToyoshimaMainHouseController(ToyoshimaBaseController):
    """
    母屋 — Waveshare RP2350 8CH（主装置）

    DI1: 赤外線ビーム（遠・外周境界）
    DI2: 赤外線ビーム（近・建物アプローチ）
    DO1: 100V 防犯ライト1（主照明）
    DO2: 100V 防犯ライト2（増設投光器）
    DO3: 100V フラッシュ（ストロボ）
    """

    DO_LIGHT_1 = 1
    DO_LIGHT_2 = 2
    DO_FLASH = 3
    # 互換エイリアス（旧パトライト）
    DO_PATLITE = 3
    DI_BEAM_FAR = 1
    DI_BEAM_NEAR = 2
    DI_BEAM_1 = 1
    DI_BEAM_2 = 2

    def _bulk_do_channels(self):
        """母屋一括はライト1+2とフラッシュ。"""
        return (self.DO_LIGHT_1, self.DO_LIGHT_2, self.DO_FLASH)

    def _flash_do_channel(self):
        return self.DO_FLASH

    def _debounce_ms_for_di(self, di):
        """母屋ビームは debounceBeamMs を使用。"""
        return getattr(self, "_debounce_beam_ms", self._di_confirm_ms)

    def note_perimeter_edge(self, di):
        """外周（DI1）の立上り時刻を覚える。"""
        if di == self.DI_BEAM_FAR:
            self._far_seen_ms = _mono_ms()

    def near_is_staged(self):
        """外周が先に反応した窓の中だけ段階侵入。"""
        seen = getattr(self, "_far_seen_ms", None)
        if seen is None:
            return False
        window = int(getattr(self, "_perimeter_ms", DEFAULT_PERIMETER_MS))
        elapsed = _mono_diff(_mono_ms(), seen)
        return 0 <= elapsed <= window

    def _near_is_intrusion(self):
        """遠が今も入っている、または直近の遠履歴があるときだけ段階侵入。"""
        levels = getattr(self, "_di_level", None) or {}
        if bool(levels.get(1)):
            return True
        return bool(self.near_is_staged())

    def _near_span_ms(self, plan):
        span = int(plan.get("light_ms") or 0)
        if plan.get("do3"):
            span = max(span, int(plan.get("flash_ms") or 0))
        return span + NEAR_RETRIGGER_COOLDOWN_MS

    def _arm_near_output_lock(self, plan):
        """至近の点灯中と消灯後は、同じ DI2 を再トリガーしない。"""
        self._near_lock_until_ms = _mono_ms() + self._near_span_ms(plan)
        self._near_wait_low = True

    def _near_retrigger_blocked(self):
        """点灯中は再検知でタイマーを延ばす。消灯後だけ無視する。"""
        if str(getattr(self, "_security_mode", "")).upper() != "2STEP":
            return False
        if getattr(self, "_auto_off_pending", False):
            return False
        until = getattr(self, "_near_lock_until_ms", None)
        if until is not None and _mono_diff(until, _mono_ms()) > 0:
            return True
        return bool(getattr(self, "_near_wait_low", False))

    def on_di_edge(self, di, prev_state, new_state):
        """威嚇点滅はレベル＋オフディレイ。それ以外は従来の立上り。"""
        if str(getattr(self, "_security_mode", "")) != SECURITY_MODE_BLINK:
            if new_state != "on" and di == self.DI_BEAM_NEAR:
                self._near_wait_low = False
            ToyoshimaBaseController.on_di_edge(self, di, prev_state, new_state)
            return
        if di not in (self.DI_BEAM_FAR, self.DI_BEAM_NEAR):
            return
        self._ensure_blink_state()
        rising = new_state == "on" and prev_state != "on"
        if rising:
            if self._chatter_blocks(di):
                # 点滅も止める。通知だけは残す。
                self.log("DI{} retreat relays held".format(di))
                self._di_level[di] = False
                self._lights_off()
                if not self._event_acked.get(di):
                    plan = self.plan_main_response(di)
                    self._notify_vps("main", di, plan["message"])
                return
            if di == self.DI_BEAM_FAR:
                self.note_perimeter_edge(di)
            if self._event_acked.get(di):
                self.log("DI{} already notified this hold".format(di))
                self._di_level[di] = True
                self._apply_two_stage_blink()
                return
            self._di_level[di] = True
            self.log("DI{} rising fire".format(di))
            self._apply_two_stage_blink()
            plan = self.plan_main_response(di)
            self._notify_vps("main", di, plan["message"])
            return
        if new_state != "on":
            self._di_level[di] = False
            self._event_acked[di] = False
            self._confirm_gen[di] = self._confirm_gen.get(di, 0) + 1
            self._di_confirmed[di] = False
            self._apply_two_stage_blink()

    def _ensure_blink_state(self):
        if getattr(self, "_blink_ready", False):
            return
        self._blink_ready = True
        self._di_level = {1: False, 2: False}
        self._blink_gen = 0
        self._blink_phase = "idle"
        self._blink_holding = False
        self._blink_hold_token = 0
        self._blink_suppress = False
        self._blink_deadline_ms = None
        self._blink_budget_ms = 0
        self._blink_started_ms = None
        self._flash_token = 0

    def _spawn(self, coro):
        try:
            task = asyncio.create_task(coro)
        except Exception as exc:
            self.log("blink task err: {}".format(exc))
            try:
                coro.close()
            except Exception:
                pass
            return None
        name = type(task).__name__
        if name in ("MagicMock", "Mock", "AsyncMock"):
            try:
                coro.close()
            except Exception:
                pass
        return task

    def _blink_outputs_allowed(self):
        force = bool(getattr(self, "_force_relay_test", False))
        if not (self._is_armed_now() or force):
            return False
        return bool(self._can_run_lights())

    def _lights_off(self):
        """点灯維持の終わり。DO1とDO2だけを必ず0へ戻す。"""
        self._set_ch(self.DO_LIGHT_1, False)
        self._set_ch(self.DO_LIGHT_2, False)

    def _blink_all_off(self):
        self._lights_off()
        self._set_ch(self.DO_FLASH, False)

    def _stop_flash(self):
        """フラッシュだけ止める。ライトの点滅ループは触らない。"""
        self._flash_token = int(getattr(self, "_flash_token", 0)) + 1
        self._set_ch(self.DO_FLASH, False)

    def _start_flash(self):
        """DO3はフラッシュ秒だけ点滅する。ライトの期限では延ばさない。"""
        if not bool(getattr(self, "_flash_enabled", True)):
            self._stop_flash()
            return
        self._flash_token = int(getattr(self, "_flash_token", 0)) + 1
        token = self._flash_token
        self._set_ch(self.DO_FLASH, True)
        self._spawn(self._flash_blink(token, self._flash_hold_ms()))

    def _retarget_light_deadline(self):
        """進行中のDO1とDO2を、今のスライダー秒の期限へ合わせ直す。"""
        self._ensure_blink_state()
        if self._blink_phase not in ("far", "near", "alone"):
            return
        started = getattr(self, "_blink_started_ms", None)
        if started is None:
            return
        ms = self._light_hold_ms()
        self._blink_budget_ms = ms
        self._blink_deadline_ms = int(started) + int(ms)

    def _blink_force_idle(self):
        self._ensure_blink_state()
        self._blink_hold_token = self._blink_hold_token + 1
        self._blink_holding = False
        self._blink_gen = self._blink_gen + 1
        self._flash_token = int(getattr(self, "_flash_token", 0)) + 1
        self._blink_phase = "idle"
        self._blink_deadline_ms = None
        self._blink_budget_ms = 0
        self._blink_started_ms = None
        self._blink_suppress = False
        self._blink_all_off()

    def _cancel_hold(self):
        self._ensure_blink_state()
        self._blink_hold_token = self._blink_hold_token + 1
        self._blink_holding = False

    def _arm_hold(self):
        """センサーが戻っても、開始時の期限より先には消さない。"""
        self._ensure_blink_state()
        if self._blink_holding:
            return
        if self._blink_phase not in ("far", "near", "alone"):
            return
        self._blink_holding = True
        self._blink_hold_token = self._blink_hold_token + 1
        token = self._blink_hold_token
        self._spawn(self._blink_hold_then_idle(token))

    async def _blink_hold_then_idle(self, token):
        """固定秒の再待ちはしない。共有期限まで200ms刻みで待つ。"""
        try:
            while int(self._blink_hold_token) == int(token):
                deadline = getattr(self, "_blink_deadline_ms", None)
                if deadline is None:
                    return
                left = _mono_diff(deadline, _mono_ms())
                if left <= 0:
                    break
                step = 200 if left > 200 else left
                await asyncio.sleep_ms(step)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self.log("blink hold err: {}".format(exc))
        if self._blink_hold_token != token:
            return
        self._close_output_window(self._blink_gen)

    def _close_output_window(self, gen):
        """維持秒が来たら点滅を止め、DO1とDO2を必ず消す。"""
        self._ensure_blink_state()
        if int(getattr(self, "_blink_gen", -1)) != int(gen):
            return
        self._blink_gen = int(gen) + 1
        self._blink_hold_token = int(getattr(self, "_blink_hold_token", 0)) + 1
        self._blink_holding = False
        self._blink_deadline_ms = None
        self._blink_phase = "idle"
        levels = getattr(self, "_di_level", None) or {}
        self._blink_suppress = bool(levels.get(1) or levels.get(2))
        self._lights_off()
        self.log("light window done")

    def _arm_output_window(self, gen, duration_ms):
        ms = self._hold_ms(duration_ms)
        now = _mono_ms()
        self._blink_started_ms = now
        self._blink_budget_ms = ms
        self._blink_deadline_ms = now + ms
        self._blink_suppress = False
        self._spawn(self._output_window_watch(gen))

    def _light_left_ms(self):
        """共有期限までの残り。命令で縮んでも、次の周期で追従する。"""
        deadline = getattr(self, "_blink_deadline_ms", None)
        if deadline is None:
            return 0
        left = _mono_diff(deadline, _mono_ms())
        if left < 0:
            return 0
        return int(left)

    async def _output_window_watch(self, gen):
        """点滅の待ちの途中でも、スライダー秒でDO1とDO2を消す。"""
        try:
            while int(self._blink_gen) == int(gen):
                left = self._light_left_ms()
                if left <= 0:
                    break
                step = 200 if left > 200 else left
                await asyncio.sleep_ms(step)
            self._close_output_window(gen)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self.log("light window err: {}".format(exc))
            self._close_output_window(gen)

    async def _blink_until_gen(self, channel, gen):
        """0.5秒点滅。期限を毎周期見て、来たらDOを0で終える。"""
        on = True
        try:
            self._set_ch(channel, True)
            while int(self._blink_gen) == int(gen):
                left = self._light_left_ms()
                if left <= 0:
                    break
                step = PATLITE_BLINK_MS if left > PATLITE_BLINK_MS else left
                await asyncio.sleep_ms(step)
                if int(self._blink_gen) != int(gen):
                    return
                if self._light_left_ms() <= 0:
                    break
                on = not on
                self._set_ch(channel, on)
            if int(self._blink_gen) == int(gen):
                self._safe_off(channel)
                self._close_output_window(gen)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self.log("blink loop err CH{}: {}".format(channel, exc))
            self._close_output_window(gen)
        finally:
            if int(getattr(self, "_blink_gen", -1)) == int(gen):
                self._safe_off(channel)

    async def _flash_blink(self, token, duration_ms):
        """DO3だけ0.5秒点滅。終わりにDO3を消し、ライトは触らない。"""
        end = _mono_ms() + self._hold_ms(duration_ms)
        on = True
        try:
            while int(getattr(self, "_flash_token", 0)) == int(token):
                left = _mono_diff(end, _mono_ms())
                if left <= 0:
                    break
                step = PATLITE_BLINK_MS if left > PATLITE_BLINK_MS else left
                await asyncio.sleep_ms(step)
                if int(getattr(self, "_flash_token", 0)) != int(token):
                    return
                left = _mono_diff(end, _mono_ms())
                if left <= 0:
                    break
                on = not on
                self._set_ch(self.DO_FLASH, on)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self.log("flash blink err: {}".format(exc))
        finally:
            if int(getattr(self, "_flash_token", 0)) == int(token):
                self._safe_off(self.DO_FLASH)

    async def _steady_until_gen(self, channel, gen):
        try:
            while self._blink_gen == gen:
                self._set_ch(channel, True)
                await asyncio.sleep_ms(200)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self.log("steady hold err CH{}: {}".format(channel, exc))
        finally:
            if self._blink_gen == gen:
                self._safe_off(channel)

    async def _steady_ms_gen(self, channel, duration_ms, gen):
        """常時点灯。共有期限が縮んだら、その場でDOを消す。"""
        try:
            self._set_ch(channel, True)
            while int(self._blink_gen) == int(gen):
                left = self._light_left_ms()
                if left <= 0:
                    break
                step = 100 if left > 100 else left
                await asyncio.sleep_ms(step)
            if int(self._blink_gen) == int(gen):
                self._safe_off(channel)
                self._close_output_window(gen)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self.log("steady hold err CH{}: {}".format(channel, exc))
            if int(self._blink_gen) == int(gen):
                self._safe_off(channel)
                self._close_output_window(gen)

    def _begin_alone_timed(self):
        """遠が無い近だけ。DO1+DO2をスライダー秒だけ点灯し、DO3は出さない。"""
        self._ensure_blink_state()
        self._cancel_hold()
        self._stop_flash()
        self._blink_gen = self._blink_gen + 1
        gen = self._blink_gen
        self._blink_phase = "alone"
        ms = self._light_hold_ms()
        self._set_ch(self.DO_LIGHT_1, True)
        self._set_ch(self.DO_LIGHT_2, True)
        self._arm_output_window(gen, ms)
        self._spawn(self._steady_ms_gen(self.DO_LIGHT_1, ms, gen))
        self._spawn(self._steady_ms_gen(self.DO_LIGHT_2, ms, gen))
        self.log("near alone work light DO1+DO2 {}ms".format(ms))

    def _begin_phase(self, phase):
        self._ensure_blink_state()
        if phase == "near" and not self._near_is_intrusion():
            self._begin_alone_timed()
            return
        self._cancel_hold()
        self._blink_gen = self._blink_gen + 1
        gen = self._blink_gen
        self._blink_phase = phase
        ms = self._light_hold_ms()
        self._arm_output_window(gen, ms)
        if phase == "far":
            self._stop_flash()
            self._set_ch(self.DO_LIGHT_1, True)
            self._set_ch(self.DO_LIGHT_2, False)
            self._spawn(self._blink_until_gen(self.DO_LIGHT_1, gen))
            self.log("two_stage_blink far {}ms".format(ms))
            return
        self._set_ch(self.DO_LIGHT_1, True)
        self._set_ch(self.DO_LIGHT_2, True)
        self._spawn(self._blink_until_gen(self.DO_LIGHT_1, gen))
        self._spawn(self._blink_until_gen(self.DO_LIGHT_2, gen))
        self._start_flash()
        self.log("two_stage_blink near {}ms".format(ms))

    def _apply_two_stage_blink(self):
        """DI1とDI2の現在値から、点灯相と点滅相を決める。"""
        self._ensure_blink_state()
        if self._chatter_blocks(1) or self._chatter_blocks(2):
            self._lights_off()
            return
        if not self._blink_outputs_allowed():
            self._blink_force_idle()
            return
        di1 = bool(self._di_level.get(1))
        di2 = bool(self._di_level.get(2))
        if getattr(self, "_blink_suppress", False):
            if di1 or di2:
                self._lights_off()
                return
            self._blink_suppress = False
        staged = self._near_is_intrusion()
        if di2 and not staged:
            if self._blink_phase != "alone":
                self._begin_alone_timed()
            return
        if di2:
            self._cancel_hold()
            if self._blink_phase != "near":
                self._begin_phase("near")
            return
        if self._blink_phase == "alone":
            return
        if di1:
            self._cancel_hold()
            if self._blink_phase != "far":
                self._begin_phase("far")
            return
        if self._blink_phase in ("far", "near", "alone"):
            self._arm_hold()
            return
        self._lights_off()

    def _pulse_two_stage_blink(self, di):
        """VPSの命令。すでに点灯中なら、期限だけスライダー秒へ直す。"""
        self._ensure_blink_state()
        if self._di_level.get(1) or self._di_level.get(2):
            self._apply_two_stage_blink()
            self._retarget_light_deadline()
            return
        if not self._blink_outputs_allowed():
            self.log("two_stage_blink pulse skipped")
            return
        if di == self.DI_BEAM_NEAR and not self._near_is_intrusion():
            self._begin_alone_timed()
            return
        phase = "near" if di == self.DI_BEAM_NEAR else "far"
        self._begin_phase(phase)
        self._arm_hold()

    def _plan_two_stage_blink(self, di):
        return self.plan_main_response(di)

    def plan_main_response(self, di):
        """
        母屋の遠近出力計画。
        遠のあと近はモードどおり。遠が無い近だけは DO1+DO2 を点灯維持秒。
        SILENT と日中（テスト OFF）と警戒 OFF はリレーを出さない。
        """
        raw = str(getattr(self, "_security_mode", "2STEP"))
        blink = raw == SECURITY_MODE_BLINK
        mode = SECURITY_MODE_BLINK if blink else raw.upper()
        silent = mode == "SILENT"
        is_near = di == self.DI_BEAM_NEAR
        near_alone = (not silent) and is_near and not self.near_is_staged()
        light_ok = (not silent) and bool(self._can_run_lights())
        if self._daytime_relay_blocked():
            light_ok = False
        if is_near:
            msg = "建物側・近センサー検知"
        else:
            msg = "外側・遠センサー検知"
        light_ms = self._light_hold_ms()
        flash_ms = self._flash_hold_ms()
        flash_ok = bool(getattr(self, "_flash_enabled", True))
        plan = {
            "mode": mode,
            "message": msg,
            "do1": False,
            "do2": False,
            "do3": False,
            "do1_pattern": "off",
            "do2_pattern": "off",
            "do3_pattern": "off",
            "near_first": near_alone,
            "force_outputs": blink,
            "light_ms": light_ms,
            "flash_ms": flash_ms,
        }
        if not light_ok:
            return plan
        if near_alone:
            plan["do1"] = True
            plan["do2"] = True
            plan["do1_pattern"] = "steady"
            plan["do2_pattern"] = "steady"
            return plan
        if mode == "DIRECT" or (mode == "2STEP" and is_near):
            plan["do1"] = True
            plan["do2"] = True
            plan["do3"] = True
            plan["do1_pattern"] = "steady"
            plan["do2_pattern"] = "steady"
            plan["do3_pattern"] = "steady"
            return plan
        if mode == "2STEP":
            plan["do1"] = True
            plan["do1_pattern"] = "steady"
            return plan
        if blink and is_near:
            plan["do1"] = True
            plan["do2"] = True
            plan["do3"] = flash_ok
            plan["do1_pattern"] = "blink"
            plan["do2_pattern"] = "blink"
            plan["do3_pattern"] = "blink" if flash_ok else "off"
            return plan
        if blink:
            plan["do1"] = True
            plan["do1_pattern"] = "blink"
            return plan
        return plan

    def _fire_di(self, di):
        if di not in (self.DI_BEAM_FAR, self.DI_BEAM_NEAR):
            return
        if di == self.DI_BEAM_NEAR and self._near_retrigger_blocked():
            self.log("DI2 cooldown ignore")
            return
        if self._chatter_blocks(di):
            plan = self.plan_main_response(di)
            self.note_perimeter_edge(di)
            self._notify_vps("main", di, plan["message"])
            self.log("DI{} retreat notify only".format(di))
            return
        self.note_perimeter_edge(di)
        force = bool(getattr(self, "_force_relay_test", False))
        plan = self.plan_main_response(di)
        if self._daytime_relay_blocked():
            self._notify_vps("main", di, plan["message"])
            self.log(
                "日中 — ライト省略（通知のみ） jst={}".format(
                    self._jst_label()
                )
            )
            return
        drive = self._is_armed_now() or force
        if (
            drive
            and plan.get("mode") == "2STEP"
            and di == self.DI_BEAM_NEAR
            and plan.get("do1")
        ):
            self._arm_near_output_lock(plan)
        if drive and plan["mode"] != "SILENT":
            self._kick_relays_now(plan)
        # 警戒OFFでも /event は1回送る
        self._notify_vps("main", di, plan["message"])
        if not drive:
            self.log("disarmed - 母屋 通知のみ")
            return
        if plan["mode"] == "SILENT":
            self.log("SILENT — ライト/フラッシュ省略")
            return
        if not self._schedule_main_response(di):
            self._safe_off(self.DO_LIGHT_1)
            self._safe_off(self.DO_LIGHT_2)
            self._safe_off(self.DO_FLASH)

    def _schedule_main_response(self, di):
        """消灯タスクを1本起動する。失敗したら呼び出し側が消灯する。"""
        self._auto_off_pending = True
        try:
            asyncio.create_task(self._main_beam_response(di))
            return True
        except Exception as exc:
            self._auto_off_pending = False
            self.log("main response err: {}".format(exc))
            return False

    def _ensure_hold_state(self):
        if getattr(self, "_ch_off_at", None) is None:
            self._ch_off_at = {}
            self._ch_token = {}
            self._ch_hold_alive = {}
            self._ch_alive_gen = {}

    def _cancel_channel_holds(self):
        """手動OFF。ループはピンを触らずに終える。"""
        self._ensure_hold_state()
        for ch in (
            self.DO_LIGHT_1,
            self.DO_LIGHT_2,
            self.DO_FLASH,
        ):
            self._ch_token[ch] = int(self._ch_token.get(ch, 0)) + 1
            self._ch_off_at[ch] = None

    def _holds_active(self):
        self._ensure_hold_state()
        now = _mono_ms()
        for off_at in self._ch_off_at.values():
            if off_at is not None and _mono_diff(off_at, now) > 0:
                return True
        return False

    def _refresh_auto_off_pending(self):
        self._auto_off_pending = self._holds_active()

    def _extend_channel_hold(self, channel, duration_ms):
        """点灯を維持したまま、消灯期限だけ後ろへずらす。"""
        self._ensure_hold_state()
        ms = self._hold_ms(duration_ms)
        self._set_ch(channel, True)
        gen = int(self._ch_token.get(channel, 0))
        self._ch_off_at[channel] = _mono_ms() + ms
        if (
            self._ch_hold_alive.get(channel)
            and self._ch_alive_gen.get(channel) == gen
        ):
            self.log("relay CH{} hold extend {}ms".format(channel, ms))
            return
        self._ch_hold_alive[channel] = True
        self._ch_alive_gen[channel] = gen
        try:
            asyncio.create_task(self._channel_hold_loop(channel))
        except Exception as exc:
            if self._ch_alive_gen.get(channel) == gen:
                self._ch_hold_alive[channel] = False
            self.log("hold task err CH{}: {}".format(channel, exc))

    def _release_channel_hold(self, channel):
        """この計画で不要な CH だけ落とす。未使用なら触らない。"""
        self._ensure_hold_state()
        if self._ch_off_at.get(channel) is None and not self._ch_hold_alive.get(channel):
            return
        self._ch_token[channel] = int(self._ch_token.get(channel, 0)) + 1
        self._ch_off_at[channel] = None
        self._set_ch(channel, False)

    async def _channel_hold_loop(self, channel):
        """期限が伸びたらピンは ON のまま待つ。期限切れのときだけ OFF。"""
        token = int(self._ch_alive_gen.get(channel, 0))
        try:
            while int(self._ch_token.get(channel, 0)) == token:
                off_at = self._ch_off_at.get(channel)
                if off_at is None:
                    return
                left = _mono_diff(off_at, _mono_ms())
                if left > 20:
                    step = left if left < 250 else 250
                    try:
                        await asyncio.sleep_ms(step)
                    except asyncio.CancelledError:
                        return
                    continue
                if self._ch_off_at.get(channel) != off_at:
                    continue
                if int(self._ch_token.get(channel, 0)) != token:
                    return
                self._ch_off_at[channel] = None
                self._safe_off(channel)
                return
        finally:
            if self._ch_alive_gen.get(channel) == token:
                self._ch_hold_alive[channel] = False
                self._refresh_auto_off_pending()

    def _apply_steady_hold(self, plan):
        """2STEP。増灯しても、既に点いている CH は OFF にしない。"""
        light_ms = plan.get("light_ms")
        flash_ms = plan.get("flash_ms")
        wanted = (
            (self.DO_LIGHT_1, bool(plan.get("do1")), light_ms),
            (self.DO_LIGHT_2, bool(plan.get("do2")), light_ms),
            (self.DO_FLASH, bool(plan.get("do3")), flash_ms),
        )
        for ch, on, ms in wanted:
            if on:
                self._extend_channel_hold(ch, ms)
            else:
                self._release_channel_hold(ch)
        self._refresh_auto_off_pending()

    def _kick_relays_now(self, plan):
        """create_task 失敗時も即時 HIGH。"""
        if (
            plan.get("mode") == "2STEP"
            and (plan.get("do1") or plan.get("do2") or plan.get("do3"))
        ):
            # 増灯の途中で、既に点いている CH を LOW にしない
            if plan.get("do1"):
                self._set_ch(self.DO_LIGHT_1, True)
            if plan.get("do2"):
                self._set_ch(self.DO_LIGHT_2, True)
            if plan.get("do3"):
                self._set_ch(self.DO_FLASH, True)
            return
        if plan.get("force_outputs"):
            self._set_ch(self.DO_LIGHT_1, bool(plan.get("do1")))
            self._set_ch(self.DO_LIGHT_2, bool(plan.get("do2")))
            self._set_ch(self.DO_FLASH, bool(plan.get("do3")))
            return
        if plan.get("do1"):
            self._set_ch(self.DO_LIGHT_1, True)
        if plan.get("do2"):
            self._set_ch(self.DO_LIGHT_2, True)
        if plan.get("do3"):
            self._set_ch(self.DO_FLASH, True)
        elif plan.get("near_first"):
            self._set_ch(self.DO_FLASH, False)

    async def _run_sensor_output_window(self, plan):
        """設定ミリ秒だけ点灯・点滅し、終わりに DO1〜DO3 を消す。"""
        gen = self._begin_output_seq()
        self._cancel_channel_holds()
        light_ms = self._hold_ms(plan.get("light_ms"))
        flash_ms = self._hold_ms(plan.get("flash_ms"))
        d1 = self._output_pattern(plan, "do1_pattern", plan.get("do1"), "steady")
        d2 = self._output_pattern(plan, "do2_pattern", plan.get("do2"), "blink")
        d3 = self._output_pattern(plan, "do3_pattern", plan.get("do3"), "steady")
        try:
            if self._daytime_relay_blocked():
                self.log("日中 — ライト省略（通知のみ）")
                return
            if d1 == "off":
                self._safe_off(self.DO_LIGHT_1)
            if d2 == "off":
                self._safe_off(self.DO_LIGHT_2)
            if d3 == "off":
                self._safe_off(self.DO_FLASH)
            tasks = []
            if d1 == "steady":
                tasks.append(
                    asyncio.create_task(
                        self._drive_steady(self.DO_LIGHT_1, light_ms)
                    )
                )
            elif d1 == "blink":
                tasks.append(
                    asyncio.create_task(
                        self._drive_blink(self.DO_LIGHT_1, light_ms)
                    )
                )
            if d2 == "steady":
                tasks.append(
                    asyncio.create_task(
                        self._drive_steady(self.DO_LIGHT_2, light_ms)
                    )
                )
            elif d2 == "blink":
                tasks.append(
                    asyncio.create_task(
                        self._drive_blink(self.DO_LIGHT_2, light_ms)
                    )
                )
            if d3 == "steady":
                tasks.append(
                    asyncio.create_task(
                        self._drive_steady(self.DO_FLASH, flash_ms)
                    )
                )
            elif d3 == "blink":
                tasks.append(
                    asyncio.create_task(
                        self._drive_blink(self.DO_FLASH, flash_ms)
                    )
                )
            self._seq_tasks = tasks
            if not tasks:
                return
            try:
                await asyncio.gather(*tasks)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.log("output seq end: {}".format(exc))
        finally:
            if self._output_seq_current(gen):
                pending = list(getattr(self, "_seq_tasks", None) or [])
                self._seq_tasks = []
                for task in pending:
                    cancel = getattr(task, "cancel", None)
                    if not cancel:
                        continue
                    try:
                        cancel()
                    except Exception:
                        pass
                self._safe_off(self.DO_LIGHT_1)
                self._safe_off(self.DO_LIGHT_2)
                self._safe_off(self.DO_FLASH)
                self._auto_off_pending = False

    def _output_pattern(self, plan, key, enabled, when_on):
        pat = plan.get(key)
        if pat in ("steady", "blink", "off"):
            return pat
        if enabled:
            return when_on
        return "off"

    async def _main_beam_response(self, di):
        """
        2STEP: 遠は DO1。近（遠のあと）は DO1+DO2+DO3 常時点灯。
        DIRECT: 遠も近（遠のあと）も DO1+DO2+DO3。
        遠が無い近だけは DO1+DO2 を点灯維持秒。フラッシュは出さない。
        点灯を始める前に、前のシーケンスのタイマーを捨てる。
        日中かつテストスイッチOFF、または警戒OFFならリレーを出さない。
        """
        if di == self.DI_BEAM_FAR:
            self.note_perimeter_edge(di)
        if self._daytime_relay_blocked():
            self._auto_off_pending = False
            self.log("日中 — ライト省略（通知のみ）")
            return
        plan = self.plan_main_response(di)
        driving = bool(plan.get("do1") or plan.get("do2") or plan.get("do3"))
        if str(plan.get("mode")) == "2STEP":
            if not driving:
                self._auto_off_pending = False
                self.log("日中 — ライト省略（通知のみ）")
                return
            await self._run_sensor_output_window(plan)
            return
        ticket = int(getattr(self, "_auto_off_ticket", 0)) + 1
        self._auto_off_ticket = ticket
        self._auto_off_pending = True
        if driving:
            self._begin_output_seq()
        try:
            self._kick_relays_now(plan)
            if not driving:
                self.log("日中 — ライト省略（通知のみ）")
                return
            tasks = []
            d1 = self._output_pattern(plan, "do1_pattern", plan["do1"], "steady")
            d2 = self._output_pattern(plan, "do2_pattern", plan["do2"], "steady")
            d3 = self._output_pattern(plan, "do3_pattern", plan["do3"], "blink")
            if d1 == "steady":
                tasks.append(
                    asyncio.create_task(
                        self._drive_steady(self.DO_LIGHT_1, plan["light_ms"])
                    )
                )
            elif d1 == "blink":
                tasks.append(
                    asyncio.create_task(
                        self._drive_blink(self.DO_LIGHT_1, plan["light_ms"])
                    )
                )
            if d2 == "steady":
                tasks.append(
                    asyncio.create_task(
                        self._drive_steady(self.DO_LIGHT_2, plan["light_ms"])
                    )
                )
            elif d2 == "blink":
                tasks.append(
                    asyncio.create_task(
                        self._drive_blink(self.DO_LIGHT_2, plan["light_ms"])
                    )
                )
            if d3 == "steady":
                tasks.append(
                    asyncio.create_task(
                        self._drive_steady(self.DO_FLASH, plan["flash_ms"])
                    )
                )
            elif d3 == "blink":
                tasks.append(
                    asyncio.create_task(
                        self._drive_blink(self.DO_FLASH, plan["flash_ms"])
                    )
                )
            self._seq_tasks = tasks
            if not tasks:
                self.log("日中 — ライト省略（通知のみ）")
                return
            try:
                await asyncio.gather(*tasks)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.log("output seq end: {}".format(exc))
        finally:
            if getattr(self, "_auto_off_ticket", None) == ticket:
                self._auto_off_pending = False


class ToyoshimaDetachedController(ToyoshimaBaseController):
    """
    はなれ — Waveshare RP2350 6CH（子機）

    DI1: 道路側センサー / DI2: 通路側センサー
    DO1: ライト（夜間のみ）
    DO2: パトライト点滅（24h）
    """

    DO_LIGHT = 1
    DO_PATLITE = 2
    DI_ROAD = 1
    DI_PATH = 2

    def _bulk_do_channels(self):
        """はなれ一括はライトのみ。"""
        return (self.DO_LIGHT,)

    def _flash_do_channel(self):
        return self.DO_PATLITE

    def _fire_di(self, di):
        if di not in (self.DI_ROAD, self.DI_PATH):
            return
        if di == self.DI_ROAD:
            msg = "外側・遠センサー検知"
        else:
            msg = "建物側・近センサー検知"
        if self._chatter_blocks(di):
            self._notify_vps("detached", di, msg)
            self.log("DI{} retreat notify only".format(di))
            return
        force = bool(getattr(self, "_force_relay_test", False))
        drive = self._is_armed_now() or force
        if drive:
            if self._can_run_lights():
                self._set_ch(self.DO_LIGHT, True)
            self._set_ch(self.DO_PATLITE, True)
        # 警戒OFFでも /event は1回送る
        self._notify_vps("detached", di, msg)
        if not drive:
            self.log("disarmed - はなれ 通知のみ")
            return
        try:
            asyncio.create_task(self._detached_response(di))
        except Exception as exc:
            self.log("detached response err: {}".format(exc))

    async def _detached_response(self, di):
        """
        DO2 パトライトは常時点滅。
        DO1 ライトは夜間スケジュールのみ。
        """
        light_task = None
        if self._can_run_lights():
            self._set_ch(self.DO_LIGHT, True)
            light_task = asyncio.create_task(
                self._drive_steady(self.DO_LIGHT, self._output_ms)
            )
        else:
            self.log("日中 — ライト省略（通知＋パトライトのみ）")
        blink_task = asyncio.create_task(
            self._drive_blink(self.DO_PATLITE, self._output_ms)
        )
        tasks = [blink_task]
        if light_task:
            tasks.append(light_task)
        await asyncio.gather(*tasks)


# ── RP2350 内蔵温度センサー ──
# ADC(4) は RP2350 で GPIO 誤認される
_CHIP_TEMP_ADC = None
_TEMP_CONV = 3.3 / 65535
_TEMP_SAMPLES = 4


def _open_chip_temp_adc():
    """
    チップ温度 ADC を開く。
    CORE_TEMP を優先し、無い場合は
    チャネル 4 / 8 へフォールバックする。
    """
    import machine

    adc_cls = machine.ADC
    core = getattr(adc_cls, "CORE_TEMP", None)
    if core is not None:
        try:
            return adc_cls(core)
        except Exception:
            pass
    last_err = None
    for ch in (4, 8):
        try:
            return adc_cls(ch)
        except Exception as exc:
            last_err = exc
    if last_err:
        raise last_err
    raise RuntimeError("chip temp ADC unavailable")


_FAN_SET_CH = None
_FAN_ON = False
_FAN_LAST_TICK_MS = 0
FAN_TICK_MS = 10000


def bind_fan_output(set_ch):
    """冷却ファン用 set_ch を登録する。"""
    global _FAN_SET_CH
    _FAN_SET_CH = set_ch


def resolve_fan_channel(available_chs=None):
    """空きリレーを選ぶ。CH1〜3は照明/解錠。"""
    if available_chs:
        if FAN_CH in available_chs:
            return FAN_CH
        for ch in (8, 7, 6, 5, 4):
            if ch in available_chs:
                return ch
        return None
    return FAN_CH


def apply_board_fan_control(temp, set_ch=None, fan_ch=None):
    """
    45℃以上でファンON、40℃以下でOFF。
    照明リレーとは独立して動かす。
    """
    global _FAN_ON
    fn = set_ch if set_ch is not None else _FAN_SET_CH
    ch = FAN_CH if fan_ch is None else fan_ch
    if temp is None or ch is None:
        return _FAN_ON
    try:
        t = float(temp)
    except Exception:
        return _FAN_ON
    want = _FAN_ON
    if t >= BOARD_TEMP_FAN_ON_C:
        want = True
    elif t <= BOARD_TEMP_FAN_OFF_C:
        want = False
    if want != _FAN_ON and fn:
        try:
            fn(ch, want)
        except Exception as exc:
            print("[豊島邸 security] fan relay err:", exc)
            return _FAN_ON
    _FAN_ON = want
    return _FAN_ON


def tick_board_fan_control(set_ch=None, available_chs=None):
    """10秒周期で盤内温度を見てファンを動かす。"""
    global _FAN_LAST_TICK_MS
    try:
        now = time.ticks_ms()
        if _FAN_LAST_TICK_MS and time.ticks_diff(now, _FAN_LAST_TICK_MS) < FAN_TICK_MS:
            return _FAN_ON
        _FAN_LAST_TICK_MS = now
    except Exception:
        pass
    ch = resolve_fan_channel(available_chs)
    temp = read_board_temperature_c()
    return apply_board_fan_control(temp, set_ch=set_ch, fan_ch=ch)


def read_board_temperature_c():
    """
    RP2350 内蔵温度センサー読み取り標準。
    換算: 27℃ - (reading - 0.706) / 0.001721
    """
    global _CHIP_TEMP_ADC
    try:
        if _CHIP_TEMP_ADC is None:
            _CHIP_TEMP_ADC = _open_chip_temp_adc()
        sensor_temp = _CHIP_TEMP_ADC
        conversion_factor = _TEMP_CONV
        acc = 0
        n = _TEMP_SAMPLES
        i = 0
        while i < n:
            acc += sensor_temp.read_u16()
            i += 1
        reading = (acc / n) * conversion_factor
        board_temp = round(27 - (reading - 0.706) / 0.001721, 1)
        if board_temp < -40 or board_temp > 125:
            return None
        return board_temp
    except Exception as exc:
        _CHIP_TEMP_ADC = None
        print("[豊島邸 security] temp read err:", exc)
        return None


def build_heartbeat_payload(building, site_id=None, device_id=None, extra=None):
    """VPS 向け heartbeat JSON（board_temp / 過熱フラグ）。"""
    payload = {
        "building": building,
        "tenantId": TENANT_ID,
        "siteId": site_id or SITE_ID,
    }
    if device_id:
        payload["deviceId"] = device_id
    if extra and isinstance(extra, dict):
        payload.update(extra)
    # 死活・温度・版・IP だけ。DI や発報フィールドは HB から落とす。
    for banned in (
        "inputStates",
        "input_states",
        "inputs",
        "di",
        "message",
        "source",
        "immediate",
        "alert",
    ):
        payload.pop(banned, None)
    # extra の後に実測温度を必ず載せる
    temp = read_board_temperature_c()
    if temp is not None:
        payload["board_temp"] = temp
        payload["boardTemp"] = temp
        if temp >= BOARD_TEMP_OVERHEAT_C:
            payload["overheat"] = True
            payload["overheat_flag"] = True
        fan_on = apply_board_fan_control(temp)
        payload["fan_on"] = fan_on
        payload["cooling_fan"] = fan_on
    return payload


def send_toyoshima_heartbeat(http_post, building, site_id=None, device_id=None):
    """
    POST /api/home/v1/toyoshima/heartbeat
    http_post: callable(path, payload) -> (body, status)
    HTTP例外でも False を返し、呼び出し元を落とさない。
    """
    path = API_TOYOSHIMA_BASE + "/heartbeat"
    try:
        payload = build_heartbeat_payload(building, site_id, device_id)
        _body, status = http_post(path, payload)
        return status == 200
    except Exception as exc:
        print("[豊島邸 security] heartbeat http err:", exc)
        return False


def _event_status_ok(status):
    """200/202 を成功とみなす。"""
    try:
        return int(status) in (200, 202)
    except Exception:
        return False


def send_toyoshima_event(http_post, building, di, message, site_id=None, device_id=None):
    """
    POST /api/home/v1/toyoshima/event
    JSON・ソケット・メモリ例外でもメインを落とさない。
    """
    path = API_TOYOSHIMA_BASE + "/event"
    payload = {
        "building": building,
        "di": di,
        "message": message,
        "tenantId": TENANT_ID,
        "siteId": site_id or SITE_ID,
        "source": "di_edge",
        "immediate": True,
    }
    if device_id:
        payload["deviceId"] = device_id

    def _post_once(body):
        try:
            _resp, status = http_post(path, body)
            return _event_status_ok(status)
        except MemoryError as exc:
            try:
                import gc
                gc.collect()
            except Exception:
                pass
            print("[豊島邸 security] event mem err:", exc)
            return False
        except OSError as exc:
            print("[豊島邸 security] event socket err:", exc)
            return False
        except Exception as exc:
            print("[豊島邸 security] event http err:", exc)
            return False

    if _post_once(payload):
        return True
    try:
        payload["message"] = "DI{} detect".format(di)
    except Exception:
        payload["message"] = "DI detect"
    if _post_once(payload):
        return True
    tiny = {
        "building": building,
        "di": di,
        "source": "di_edge",
        "tenantId": TENANT_ID,
    }
    try:
        return _post_once(tiny)
    except Exception as exc:
        print("[豊島邸 security] event fallback err:", exc)
        return False


def _sleep_heartbeat_retry(kick_wdt=None):
    """再試行の待ち。合計は 10 秒。
    400ms ごとに給餌する。
    1 秒の sleep は使わない。
    """
    left = int(HEARTBEAT_RETRY_WAIT_SEC * 1000)
    while left > 0:
        if kick_wdt:
            try:
                kick_wdt()
            except Exception:
                pass
        step = 400 if left >= 400 else left
        try:
            time.sleep_ms(step)
        except Exception:
            time.sleep(step / 1000.0)
        left -= step


def send_heartbeat_with_retry(send_fn, building=None, kick_wdt=None):
    """
    HTTP失敗時は 10 秒待って最大 3 回再試行。
    例外でもプロセスを落とさない。
    3 回失敗したら False を返し、
    呼び出し側は次の 5 分周期まで待つ。
    """
    last_exc = None
    for attempt in range(1, HEARTBEAT_RETRY_MAX + 1):
        try:
            if building is None:
                ok = bool(send_fn())
            else:
                ok = bool(send_fn(building))
            if ok:
                return True
        except Exception as exc:
            last_exc = exc
            print(
                "[豊島邸 security] heartbeat err try {}: {}".format(
                    attempt, exc
                )
            )
        if attempt < HEARTBEAT_RETRY_MAX:
            print(
                "[豊島邸 security] retry wait {}s ({}/{})".format(
                    HEARTBEAT_RETRY_WAIT_SEC,
                    attempt,
                    HEARTBEAT_RETRY_MAX,
                )
            )
            _sleep_heartbeat_retry(kick_wdt)
    if last_exc is not None:
        print(
            "[豊島邸 security] give up until next 5min:",
            last_exc,
        )
    else:
        print("[豊島邸 security] give up until next 5min")
    return False


async def send_heartbeat_with_retry_async(send_fn, building="main"):
    """
    async 版。失敗時は 10 秒待って最大 3 回。
    全滅しても例外は外へ出さない。
    """
    last_exc = None
    for attempt in range(1, HEARTBEAT_RETRY_MAX + 1):
        try:
            ok = bool(send_fn(building))
            if ok:
                return True
        except Exception as exc:
            last_exc = exc
            print(
                "[豊島邸 security] heartbeat err try {}: {}".format(
                    attempt, exc
                )
            )
        if attempt < HEARTBEAT_RETRY_MAX:
            print(
                "[豊島邸 security] retry wait {}s ({}/{})".format(
                    HEARTBEAT_RETRY_WAIT_SEC,
                    attempt,
                    HEARTBEAT_RETRY_MAX,
                )
            )
            left = HEARTBEAT_RETRY_WAIT_SEC
            while left > 0:
                step = 0.4 if left > 0.4 else left
                await asyncio.sleep(step)
                left -= step
    if last_exc is not None:
        print(
            "[豊島邸 security] give up until next 5min:",
            last_exc,
        )
    else:
        print("[豊島邸 security] give up until next 5min")
    return False


def run_boot_heartbeat_once(send_heartbeat, building="main"):
    """
    電源投入・USB 再接続直後の 0 秒 heartbeat。
    5 分待機ループに入る前に必ず呼ぶ。
    """
    try:
        print("[豊島邸 security] boot heartbeat 0sec")
        return bool(send_heartbeat(building))
    except Exception as exc:
        print("[豊島邸 security] boot heartbeat err:", exc)
        return False


async def heartbeat_loop(send_heartbeat, building="main"):
    """
    RP2350 メインループから起動する 5 分周期 heartbeat。
    起動直後 0 秒で 1 発送信し、以降は HEARTBEAT_INTERVAL_SEC。
    HTTP失敗は 10 秒×最大 3 回再試行し、
    全滅しても次の 5 分まで安全にスリープする。

    send_heartbeat: callable(building) -> bool
    """
    # 待機ループ前に即時送信（電源投入時の即時オンライン復帰）
    run_boot_heartbeat_once(send_heartbeat, building)
    while True:
        left_ms = int(HEARTBEAT_INTERVAL_SEC * 1000)
        while left_ms > 0:
            step = 400 if left_ms >= 400 else left_ms
            await asyncio.sleep_ms(step)
            left_ms -= step
        try:
            await send_heartbeat_with_retry_async(
                send_heartbeat, building
            )
        except Exception as exc:
            print("[豊島邸 security] heartbeat loop err:", exc)


# ── 物理ウォッチドッグ（WDT） ──

def init_watchdog(timeout_ms=None):
    """
    8 秒タイムアウトの物理 WDT を有効化。
    ハング時は自動リブート。ホストテストでは None。
    """
    ms = int(timeout_ms if timeout_ms is not None else WDT_TIMEOUT_MS)
    try:
        import machine

        wdt = machine.WDT(timeout=ms)
        print("[豊島邸 security] WDT enabled {}ms".format(ms))
        return wdt
    except Exception as exc:
        print("[豊島邸 security] WDT unavailable:", exc)
        return None


def kick_watchdog(wdt):
    """メインループから定期キック。"""
    if wdt is None:
        return
    try:
        wdt.feed()
    except Exception as exc:
        print("[豊島邸 security] WDT feed err:", exc)
