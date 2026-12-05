"""
DI赤外線センサー連動
段階的防犯ライト制御（uasyncio）

DI1=駐車場センサー / DI2=ガレージセンサー
板橋の DI1/DI2 は B接点（NC）。
LED点灯が正常待機、消灯が検知。
正規化後の検知だけを保護へ渡す。
DO2/CH2=外側100V 防犯ライト (GPIO18)
DO3/CH3=100V投光器 防犯ライト (GPIO19)
CH1 は電気錠ワンショット専用。防犯ライトでは駆動しない。
サーバーから動的同期したルールで動作。
DI1/DI2 検知時は DO2+DO3 を維持秒数（既定 45 秒）点灯する。

点灯時間帯は JST（UTC+9）で判定する。
VPS が渡した jstMinutes を正とし、無いときだけ NTP の UTC に +9 時間する。
17:00〜06:00 のような日跨ぎも同じ関数で扱う。
日中かつ daytime_test_mode / force_relay_test が OFF のとき、
センサーでは DO2/DO3 を出さない。通知は続ける。手動点灯は時間帯を見ない。
"""

import time

try:
    from lib.tisly_chatter_guard import ChatterGuard
except ImportError:
    ChatterGuard = None

# OTA がこの文字列から版を読む（config.py は実機上書きしない）
# 1.6.20 は未指定DIの初期を B接点にした。
# DI1 と DI2 は従来どおり NC。1.2 系には合わせない。
FIRMWARE_LOGIC_VERSION = "1.6.20"

# ntptime.settime() は RTC を UTC のままにする。
# 昼夜判定は毎回 time.time() + 32400 を JST とする。
# 32400 は基板の時計へ書き戻さない。
# 書き戻すと次の判定でさらに 9 時間進む。
JST_OFFSET_SEC = 32400


def jst_hms(utc_sec):
    """UTC 秒を日本時間の時・分・秒にする。

    足すのは 32400 秒だけ。
    gmtime はタイムゾーンを重ねない。
    localtime は PC 上でさらに 9 時間進む。
    足した秒は RTC へ書き戻さない。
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

try:
    import uasyncio as asyncio
except ImportError:
    import asyncio

# デフォルト（サーバー未同期時）
_DEFAULT_DURATION_MS = 45_000
_DEFAULT_PERIMETER_MS = 120_000
_DEFAULT_STROBE_ON_MS = 250
_DEFAULT_STROBE_OFF_MS = 250
# DI 確定時間（短パルス検知・チャタ抑制）
_DEFAULT_DI_CONFIRM_MS = 50
# 時間指定の既定（JST 18:00〜06:00）
_DEFAULT_SCHEDULE_START = "18:00"
_DEFAULT_SCHEDULE_END = "06:00"

CH_24V = 2
CH_100V = 3
DI_OUTER = 1
DI_INNER = 2
# 板橋自宅 DO→GPIO（CUSTOMER_DEVICES）
# DO2 / GPIO18 = 外側100V
# DO3 / GPIO19 = 投光器
ITABASHI_LIGHT_GPIO = {
    CH_24V: 18,
    CH_100V: 19,
}
MANUAL_ON_COMMANDS = (
    "light_24v_on",
    "light_24v_strobe",
    "light_100v_on",
    "light_all_on",
)
MANUAL_OFF_COMMANDS = (
    "light_24v_off",
    "light_100v_off",
    "light_all_off",
)


def _hold_ms(raw, fallback_ms):
    """点灯維持をミリ秒にする。

    5〜180 は秒、1000〜300000 はミリ秒。
    豊島邸の flash_duration_sec はここでは読まない。
    """
    try:
        value = int(raw)
    except Exception:
        return int(fallback_ms)
    if 1000 <= value <= 300000:
        return value
    if 5 <= value <= 180:
        return value * 1000
    return int(fallback_ms)


def _clamp_pulse_ms(ms, default_ms):
    """点灯維持 ms を 1〜300 秒に収める。"""
    try:
        value = int(ms)
    except Exception:
        value = int(default_ms)
    if value < 1000:
        return 1000
    if value > 300000:
        return 300000
    return value


def is_vps_sensor_command(cmd):
    """VPS 擬似発報の点灯命令か。"""
    raw = str(cmd or "").strip()
    if raw in ("sensor_di1", "sensor_di2"):
        return True
    if raw.startswith("light_sensor_pulse_"):
        return True
    if raw.startswith("sensor_pulse_"):
        return True
    return False


def parse_vps_sensor_command(cmd, default_ms=_DEFAULT_DURATION_MS):
    """pattern と維持 ms を返す。"""
    raw = str(cmd or "").strip()
    pattern = "A"
    ms = int(default_ms)
    if raw == "sensor_di1":
        return "A", _clamp_pulse_ms(ms, default_ms)
    if raw == "sensor_di2":
        return "C", _clamp_pulse_ms(ms, default_ms)
    if raw.startswith("light_sensor_pulse_"):
        suffix = raw[len("light_sensor_pulse_"):]
        try:
            ms = int(suffix)
        except Exception:
            ms = int(default_ms)
        return "A", _clamp_pulse_ms(ms, default_ms)
    if raw.startswith("sensor_pulse_"):
        parts = raw.split("_")
        # sensor_pulse_A_66000
        if len(parts) >= 4:
            letter = str(parts[2] or "A").upper()
            if letter in ("A", "B", "C"):
                pattern = letter
            try:
                ms = int(parts[3])
            except Exception:
                ms = int(default_ms)
        return pattern, _clamp_pulse_ms(ms, default_ms)
    return None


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
        h, m = 18, 0
        fb = fallback.split(":")
        try:
            h = int(fb[0])
            m = int(fb[1])
        except Exception:
            pass
    if h < 0 or h > 23 or m < 0 or m > 59:
        return 18, 0
    return h, m


def _hm_to_minutes(h, m):
    return h * 60 + m


def _coerce_bool(value):
    """JSON の真偽。文字列の false は OFF。"""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    text = str(value or "").strip().lower()
    if text in ("1", "true", "yes", "on"):
        return True
    return False


def utc_epoch_to_jst_minutes(utc_sec):
    """UTC epoch を JST の分（0-1439）にする。

    MicroPython の time.localtime() はタイムゾーンを持たず
    UTC の時分を返す。それをそのまま 17:00〜06:00 と比べると
    夜間なのにライトが消える。localtime は使わず +9 時間する。
    """
    hour, minute, _sec = jst_hms(utc_sec)
    return (hour * 60 + minute) % (24 * 60)


class SecurityLightController:
    """DI1/DI2 段階侵入に応じた防犯ライト制御。"""

    def __init__(self, set_ch, send_heartbeat=None):
        self._set_output = set_ch
        self._send_heartbeat = send_heartbeat
        self.chatter = ChatterGuard() if ChatterGuard else None
        self._perimeter_until_ms = 0
        self._seq_id = 0
        self._active_task = None
        self._manual_task = None
        self._manual_hold = False
        self._rules_version = 0
        self._guard_mode = "night_only"
        self._schedule_start = _DEFAULT_SCHEDULE_START
        self._schedule_end = _DEFAULT_SCHEDULE_END
        self._light_start = _DEFAULT_SCHEDULE_START
        self._light_end = _DEFAULT_SCHEDULE_END
        self._guard_active = True
        self._vps_jst_minutes = 0
        self._vps_jst_ticks = 0
        self._vps_jst_valid = False
        # NTP 成功後だけ RTC を UTC として +9 する
        self._ntp_utc_ready = False
        self._vps_light_active = True
        self._vps_light_active_set = False
        # 未受信のあいだは日中のセンサー点灯を出さない
        self._force_relay_test = False
        self._security_paused = False
        self._di1_duration_ms = _DEFAULT_DURATION_MS
        # GPIO44 滞留判定。未設定のときは 3 秒。
        self._mmwave_dwell_sec = 3
        self._di2_duration_ms = _DEFAULT_DURATION_MS
        self._di2_standalone_ms = _DEFAULT_DURATION_MS
        self._di1_mode = "steady"
        self._di2_mode = "fast_blink"
        self._di2_100v_mode = "steady"
        self._di2_standalone_24v = "steady"
        self._di2_standalone_100v = "steady"
        self._perimeter_flag_ms = _DEFAULT_PERIMETER_MS
        self._strobe_on_ms = _DEFAULT_STROBE_ON_MS
        self._strobe_off_ms = _DEFAULT_STROBE_OFF_MS
        # di -> ON 開始 ticks / 確定済みフラグ
        self._di_confirm_ms = _DEFAULT_DI_CONFIRM_MS
        self._di_confirmed = {}
        self._confirm_gen = {}
        self._get_di = None

    def set_di_reader(self, get_di):
        """現在の DI 状態を返す callable(di) -> 'on'|'off' を登録。"""
        self._get_di = get_di

    def _sync_vps_clock(self, rules):
        """VPS の JST 分を毎回同期する。
        version が変わらなくても時刻は更新する。
        """
        if "jstMinutes" in rules:
            try:
                jm = int(rules.get("jstMinutes"))
                if 0 <= jm <= 1439:
                    self._vps_jst_minutes = jm
                    self._vps_jst_valid = True
                    try:
                        self._vps_jst_ticks = time.ticks_ms()
                    except Exception:
                        self._vps_jst_ticks = 0
            except Exception:
                pass
        if "lightScheduleActive" in rules:
            self._vps_light_active = bool(
                rules.get("lightScheduleActive")
            )
            self._vps_light_active_set = True

    def _sync_daytime_test(self, rules):
        """昼間テスト。false の日中はセンサーで DO を出さない。"""
        if "daytime_test_mode" in rules:
            self._force_relay_test = _coerce_bool(
                rules.get("daytime_test_mode")
            )
        elif "daytimeTestMode" in rules:
            self._force_relay_test = _coerce_bool(
                rules.get("daytimeTestMode")
            )
        elif "force_relay_test" in rules:
            self._force_relay_test = _coerce_bool(
                rules.get("force_relay_test")
            )
        elif "forceRelayTest" in rules:
            self._force_relay_test = _coerce_bool(
                rules.get("forceRelayTest")
            )

    def _sync_live_light_settings(self, rules):
        """点灯窓と維持秒は version が同じでも毎回反映する。"""
        self._sync_daytime_test(rules)
        if (
            "scheduleStart" in rules
            or "light_start" in rules
            or "lightStart" in rules
        ):
            self._schedule_start = str(
                rules.get("scheduleStart", self._schedule_start)
            )
            self._light_start = str(
                rules.get(
                    "light_start",
                    rules.get("lightStart", self._schedule_start),
                )
            )
        if (
            "scheduleEnd" in rules
            or "light_end" in rules
            or "lightEnd" in rules
        ):
            self._schedule_end = str(
                rules.get("scheduleEnd", self._schedule_end)
            )
            self._light_end = str(
                rules.get(
                    "light_end",
                    rules.get("lightEnd", self._schedule_end),
                )
            )
        light_raw = rules.get("lighting_duration_sec")
        if light_raw is None:
            light_raw = rules.get("light_duration_sec")
        master_ms = (
            _hold_ms(light_raw, self._di1_duration_ms)
            if light_raw is not None
            else None
        )
        di1_raw = rules.get("di1DurationMs")
        if master_ms is not None:
            di1_ms = (
                _hold_ms(di1_raw, master_ms)
                if di1_raw is not None
                else master_ms
            )
            if di1_ms < master_ms:
                di1_ms = master_ms
            self._di1_duration_ms = di1_ms
        elif di1_raw is not None:
            self._di1_duration_ms = _hold_ms(
                di1_raw, self._di1_duration_ms
            )
        alert_raw = rules.get("di2AlertDurationMs")
        if alert_raw is not None:
            self._di2_duration_ms = _hold_ms(
                alert_raw, self._di1_duration_ms
            )
        elif master_ms is not None:
            self._di2_duration_ms = master_ms
        solo_raw = rules.get("di2StandaloneDurationMs")
        if solo_raw is not None:
            self._di2_standalone_ms = _hold_ms(
                solo_raw, self._di2_duration_ms
            )
        elif master_ms is not None:
            self._di2_standalone_ms = self._di2_duration_ms

    def apply_rules(self, rules):
        """VPS から最新防犯ルール JSON を反映。"""
        if not rules or not isinstance(rules, dict):
            return False
        self._sync_mmwave_dwell(rules)
        self._sync_vps_clock(rules)
        self._sync_live_light_settings(rules)
        ver = int(rules.get("version", 0))
        if ver <= self._rules_version and ver > 0:
            return False
        self._rules_version = ver if ver > 0 else self._rules_version + 1
        mode = str(rules.get("guardMode", "night_only"))
        if mode in ("always", "night_only", "scheduled", "off"):
            self._guard_mode = mode
        self._schedule_start = str(
            rules.get("scheduleStart", _DEFAULT_SCHEDULE_START)
        )
        self._schedule_end = str(
            rules.get("scheduleEnd", _DEFAULT_SCHEDULE_END)
        )
        self._light_start = str(
            rules.get(
                "light_start",
                rules.get("lightStart", self._schedule_start),
            )
        )
        self._light_end = str(
            rules.get(
                "light_end",
                rules.get("lightEnd", self._schedule_end),
            )
        )
        self._guard_active = bool(rules.get("guardActive", True))
        self._security_paused = bool(rules.get("securityPaused", False))
        # 板橋の維持秒。flash_duration_sec は豊島邸専用なので無視する。
        light_raw = rules.get("lighting_duration_sec")
        if light_raw is None:
            light_raw = rules.get("light_duration_sec")
        master_ms = (
            _hold_ms(light_raw, self._di1_duration_ms)
            if light_raw is not None
            else None
        )
        di1_raw = rules.get("di1DurationMs")
        if master_ms is not None:
            di1_ms = (
                _hold_ms(di1_raw, master_ms)
                if di1_raw is not None
                else master_ms
            )
            # ch パルスの 5 秒上限が di1DurationMs に残っても
            # 点灯維持スライダーを消灯時刻にする
            if di1_ms < master_ms:
                di1_ms = master_ms
            self._di1_duration_ms = di1_ms
        elif di1_raw is not None:
            self._di1_duration_ms = _hold_ms(
                di1_raw, self._di1_duration_ms
            )
        alert_raw = rules.get("di2AlertDurationMs")
        if alert_raw is not None:
            self._di2_duration_ms = _hold_ms(
                alert_raw, self._di1_duration_ms
            )
        elif master_ms is not None:
            self._di2_duration_ms = master_ms
        solo_raw = rules.get("di2StandaloneDurationMs")
        if solo_raw is not None:
            self._di2_standalone_ms = _hold_ms(
                solo_raw, self._di2_duration_ms
            )
        elif master_ms is not None:
            self._di2_standalone_ms = self._di2_duration_ms
        self._di1_mode = str(rules.get("di1LightMode", "steady"))
        self._di2_mode = str(rules.get("di2LightMode", "fast_blink"))
        self._di2_100v_mode = str(
            rules.get("di2Light100vMode", "steady")
        )
        self._di2_standalone_24v = str(
            rules.get("di2Standalone24vMode", "steady")
        )
        self._di2_standalone_100v = str(
            rules.get("di2Standalone100vMode", "steady")
        )
        self._perimeter_flag_ms = int(
            rules.get("perimeterFlagMs", _DEFAULT_PERIMETER_MS)
        )
        self._strobe_on_ms = int(
            rules.get("strobeOnMs", _DEFAULT_STROBE_ON_MS)
        )
        self._strobe_off_ms = int(
            rules.get("strobeOffMs", _DEFAULT_STROBE_OFF_MS)
        )
        confirm = int(
            rules.get("diConfirmMs", self._di_confirm_ms)
        )
        # 50〜300ms を許可（早歩き検知は 50ms）
        if 50 <= confirm <= 300:
            self._di_confirm_ms = confirm
        self.log(
            "rules synced v{} mode={} light={}~{} active={} paused={} di1={}s confirm={}ms".format(
                self._rules_version,
                self._guard_mode,
                self._light_start,
                self._light_end,
                self._can_run_lights(),
                self._security_paused,
                self._di1_duration_ms // 1000,
                self._di_confirm_ms,
            )
        )
        return True

    def log(self, msg):
        print("[tisly security]", msg)

    def sync_ntp_clock(self):
        """NTP で RTC を UTC にする。失敗しても点灯は止めない。

        settime() の直後に time.time() + 32400 を読み、
        日本時間として確定する。
        9 時間は RTC へ足さない。
        心拍のたびに settime しても UTC のまま。
        """
        try:
            import ntptime
        except Exception:
            return False
        try:
            try:
                ntptime.timeout = 2
            except Exception:
                pass
            ntptime.settime()
            utc_sec = int(time.time())
        except Exception:
            return False
        hour, minute, _sec = jst_hms(utc_sec)
        self._ntp_utc_ready = True
        try:
            self.log("NTP後JST {:02d}:{:02d}".format(hour, minute))
        except Exception:
            pass
        return True

    def _set_ch(self, channel, on):
        """防犯ライトは DO2/DO3 のみ。CH1 電気錠は駆動しない。"""
        try:
            ch = int(channel)
        except Exception:
            ch = 0
        if ch == 1:
            self.log("skip CH1 electric lock one-shot")
            return
        self._set_output(ch, on)

    def _jst_minutes(self):
        """点灯窓判定用の JST 分（0-1439）。

        NTP 成功後は毎回 time.time() + 32400 を JST にする。
        32400 は RTC へ書き戻さない。
        NTP 前だけ、サーバーが渡した日本時間を使う。
        """
        if self._ntp_utc_ready:
            try:
                hour, minute, _sec = jst_hms(int(time.time()))
                return (hour * 60 + minute) % (24 * 60)
            except Exception:
                pass
        if self._vps_jst_valid:
            extra = 0
            try:
                elapsed = time.ticks_diff(
                    time.ticks_ms(), self._vps_jst_ticks
                )
                if elapsed < 0:
                    elapsed = 0
                extra = int(elapsed) // 60000
            except Exception:
                extra = 0
            return (int(self._vps_jst_minutes) + extra) % (24 * 60)
        utc_sec = 0
        try:
            utc_sec = int(time.time())
        except Exception:
            utc_sec = 0
        if utc_sec < 0:
            utc_sec = 0
        return utc_epoch_to_jst_minutes(utc_sec)

    def _is_in_light_schedule(self):
        """防犯ライト点灯時間帯（日跨ぎ対応）。"""
        sh, sm = _parse_hm(self._light_start, _DEFAULT_SCHEDULE_START)
        eh, em = _parse_hm(self._light_end, _DEFAULT_SCHEDULE_END)
        now = self._jst_minutes()
        start = _hm_to_minutes(sh, sm)
        end = _hm_to_minutes(eh, em)
        if start == end:
            return True
        if start < end:
            return now >= start and now < end
        return now >= start or now < end

    def _is_in_schedule_window(self):
        """互換: 旧 scheduleStart/End 参照。"""
        return self._is_in_light_schedule()

    def _is_guard_active_now(self):
        """互換: 防犯ライト点灯可否（時間帯のみ）。"""
        return self._can_run_lights()

    def _is_armed_now(self):
        """OFF/一時停止以外なら監視・通知は 24 時間継続。"""
        if self._security_paused:
            return False
        if self._guard_mode == "off":
            return False
        return True

    def _can_run_lights(self):
        """センサー連動の点灯可否。
        夜間は昼間テストを見ずに点灯する。
        日中かつテスト OFF のときだけ DO2/DO3 を出さない。
        手動命令は execute_manual 側でバイパスする。
        """
        if self._security_paused:
            self.log("security paused - lights off")
            return False
        if self._guard_mode == "off":
            self.log("guard off (DISARMED) - lights off")
            return False
        if self._is_in_light_schedule():
            return True
        if self._force_relay_test:
            self.log("daytime test ON - sensor lights allowed")
            return True
        now = self._jst_minutes()
        self.log(
            "outside light schedule (%s~%s) jst=%02d:%02d daytime test OFF - DO2/DO3 blocked"
            % (
                self._light_start,
                self._light_end,
                now // 60,
                now % 60,
            )
        )
        return False

    def _sync_mmwave_dwell(self, rules):
        """滞留秒だけ先に取る。版番号を待たない。"""
        raw = None
        if "mmwaveHoldSeconds" in rules:
            raw = rules.get("mmwaveHoldSeconds")
        elif "mmwaveDwellSec" in rules:
            raw = rules.get("mmwaveDwellSec")
        else:
            return
        try:
            sec = int(raw)
        except Exception:
            return
        if sec < 1:
            sec = 1
        if sec > 300:
            sec = 300
        self._mmwave_dwell_sec = sec

    def mmwave_dwell_sec(self):
        return int(self._mmwave_dwell_sec or 3)

    def set_mmwave_hold_sec(self, sec):
        """心拍の滞留秒だけを反映する。他の設定は触らない。"""
        self._sync_mmwave_dwell({"mmwaveHoldSeconds": sec})

    def arm_mmwave_dwell_lights(self):
        """滞留のとき DO2 と DO3 だけ点ける。
        夜間か昼間テストのときだけ。CH1 は触らない。
        維持は既存の点灯秒。上限は 600 秒。
        """
        if not self._can_run_lights():
            self.log("mmwave dwell outside window")
            return False
        ms = int(self._di1_duration_ms or 45000)
        if ms > 600000:
            ms = 600000
        if ms < 1000:
            ms = 1000
        self._start_sequence("M", ms)
        return True

    def _arm_do2_do3(self, mode_do2, mode_do3, duration_ms):
        """DI 検知の瞬間に DO2/DO3 を ON する。CH1 は触らない。"""
        armed = False
        if mode_do2 != "off":
            self._set_ch(CH_24V, True)
            armed = True
        if mode_do3 != "off":
            self._set_ch(CH_100V, True)
            armed = True
        if armed:
            self.log(
                "DO2+DO3 security lights ON {}s".format(
                    int(duration_ms) // 1000
                )
            )
        return armed

    def _can_run(self):
        """互換: ライト連動可否。"""
        return self._can_run_lights()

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
        板橋の DI1 と DI2 は B接点。
        LED点灯は待機、消灯が検知。
        50ms の確定時間は変えない。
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

    def silence_for_chatter(self):
        """ライトだけ切る。電気錠の CH1 は触らない。"""
        for channel in (CH_24V, CH_100V):
            try:
                self._set_output(channel, False)
            except Exception:
                pass

    def _notify_retreat_only(self, di):
        """退避中の立上り。ライトは出さず通知だけ。"""
        if not self._is_armed_now():
            self.log("disarmed - retreat notify skipped")
            return
        if di == DI_OUTER:
            self._notify_vps("security event DI1 pattern_a", "A")
            return
        if self._perimeter_active():
            self._notify_vps("security event DI2 pattern_b", "B")
            return
        self._notify_vps("security event DI2 pattern_c", "C")

    def chatter_sensor_name(self, di):
        if int(di) == DI_OUTER:
            return "駐車場センサー"
        if int(di) == DI_INNER:
            return "ガレージセンサー"
        return "DI{}".format(di)

    def on_di_edge(self, di, prev_state, new_state):
        """立上りで DO2/DO3 を即時 ON。

        poll 側の 50ms デバウンス後に届く。
        追加の非同期確認は HTTP ブロック中に取りこぼすため使わない。
        """
        if di not in (DI_OUTER, DI_INNER):
            return
        if new_state == "on" and prev_state != "on":
            if self._chatter_blocks(di):
                # 電気錠は触らない。通知だけ残す。
                self.log("DI{} retreat relays held".format(di))
                self.silence_for_chatter()
                if not self._di_confirmed.get(di):
                    self._di_confirmed[di] = True
                    self._notify_retreat_only(di)
                return
            if self._di_confirmed.get(di):
                self.log("DI{} already latched this hold".format(di))
                return
            self._di_confirmed[di] = True
            self.log("DI{} rising fire".format(di))
            self._fire_di(di)
        elif new_state != "on":
            self._confirm_gen[di] = self._confirm_gen.get(di, 0) + 1
            self._di_confirmed[di] = False

    async def _confirm_rising(self, di, gen):
        """confirm_ms 継続 ON なら 1 回だけパターン起動。"""
        await asyncio.sleep_ms(self._di_confirm_ms)
        if self._confirm_gen.get(di) != gen:
            return
        state = "on"
        if self._get_di:
            try:
                state = self._get_di(di)
            except Exception:
                state = "off"
        if state != "on":
            self.log("DI{} chatter - confirm aborted".format(di))
            self._note_chatter_abort(di)
            return
        if self._di_confirmed.get(di):
            return
        self._di_confirmed[di] = True
        self.log(
            "DI{} confirmed after {}ms hold".format(di, self._di_confirm_ms)
        )
        self._fire_di(di)

    def _fire_di(self, di):
        if di == DI_OUTER:
            self._on_di1_detected()
        elif di == DI_INNER:
            self._on_di2_detected()

    def tick_di(self, di, state, start_timer=False):
        """互換スタブ（非同期確定へ移行済み）。"""
        pass

    def tick_from_states(self, input_states):
        """互換スタブ（非同期確定へ移行済み）。"""
        pass

    def _perimeter_active(self):
        return time.ticks_diff(
            self._perimeter_until_ms, time.ticks_ms()
        ) > 0

    def _set_perimeter_flag(self):
        self._perimeter_until_ms = time.ticks_add(
            time.ticks_ms(), self._perimeter_flag_ms
        )

    def _clear_perimeter_flag(self):
        self._perimeter_until_ms = 0

    def _notify_vps(self, message, pattern):
        self.log(message)
        if self._send_heartbeat:
            try:
                self._send_heartbeat()
            except Exception as exc:
                print("[tisly security] heartbeat err:", exc)

    def _on_di1_detected(self):
        self.log("DI1 detected -> Pattern A")
        if not self._is_armed_now():
            self.log("disarmed - DI1 ignored")
            return
        self._set_perimeter_flag()
        self._notify_vps("security event DI1 pattern_a", "A")
        if not self._can_run_lights():
            return
        mode = self._di1_mode
        if mode == "off":
            self.log("Pattern A: lights OFF (config)")
            return
        mode_100v = "steady" if mode == "strobe" else mode
        self._arm_do2_do3(mode, mode_100v, self._di1_duration_ms)
        self._start_sequence("A")

    def _on_di2_detected(self):
        if not self._is_armed_now():
            self.log("disarmed - DI2 ignored")
            return
        if self._perimeter_active():
            self.log("DI2 within perimeter -> Pattern B")
            self._notify_vps("security event DI2 pattern_b", "B")
            if not self._can_run_lights():
                return
            self._arm_do2_do3(
                self._di2_mode,
                self._di2_100v_mode,
                self._di2_duration_ms,
            )
            self._start_sequence("B")
        else:
            self.log("DI2 alone -> Pattern C")
            self._notify_vps("security event DI2 pattern_c", "C")
            if not self._can_run_lights():
                return
            self._arm_do2_do3(
                self._di2_standalone_24v,
                self._di2_standalone_100v,
                self._di2_standalone_ms,
            )
            self._start_sequence("C")

    def _start_sequence(self, pattern, duration_ms=None):
        self._seq_id += 1
        seq_id = self._seq_id
        if self._active_task is not None:
            try:
                self._active_task.cancel()
            except Exception:
                pass
        try:
            self._active_task = asyncio.create_task(
                self._run_sequence(pattern, seq_id, duration_ms)
            )
        except Exception as exc:
            self.log("sequence start err: {}".format(exc))
            self._active_task = None

    def _all_security_off(self):
        self._set_ch(CH_24V, False)
        self._set_ch(CH_100V, False)

    async def _run_sequence(self, pattern, seq_id, duration_ms=None):
        try:
            if pattern == "A":
                await self._pattern_a(seq_id, duration_ms)
            elif pattern == "B":
                await self._pattern_b(seq_id, duration_ms)
            elif pattern == "C":
                await self._pattern_c(seq_id, duration_ms)
            elif pattern == "M":
                await self._pattern_mmwave(seq_id, duration_ms)
        except asyncio.CancelledError:
            # 後継の序列が既に始まっているときは消灯しない。
            # 約5秒後に届く次命令がコイルを落とす競合を防ぐ。
            if not self._manual_hold and self._seq_id == seq_id:
                self._all_security_off()
            raise
        finally:
            if self._seq_id == seq_id:
                self._active_task = None

    def _seq_alive(self, seq_id):
        return self._seq_id == seq_id

    async def _pattern_mmwave(self, seq_id, duration_ms=None):
        """GPIO44 滞留。DO2 と DO3 を同時に点ける。"""
        ms = int(duration_ms or self._di1_duration_ms or 45000)
        if ms > 600000:
            ms = 600000
        self.log("mmwave dwell lights {}s".format(ms // 1000))
        await self._run_dual_lights(seq_id, ms, "steady", "steady")
        if self._seq_alive(seq_id):
            self._all_security_off()

    async def _pattern_a(self, seq_id, duration_ms=None):
        """駐車場センサー (DI1): DO2 + DO3 を同時点灯。"""
        mode = self._di1_mode
        if not duration_ms:
            duration_ms = self._di1_duration_ms
        if mode == "off":
            self.log("Pattern A: lights OFF (config)")
            return
        # DI1 でも外側100V(DO2) と投光器(DO3) を連動点灯
        mode_100v = "steady" if mode == "strobe" else mode
        self.log(
            "Pattern A: DO2+DO3 on mode={} {}s".format(
                mode, duration_ms // 1000
            )
        )
        await self._run_dual_lights(seq_id, duration_ms, mode, mode_100v)
        if self._seq_alive(seq_id):
            self._all_security_off()

    async def _pattern_b(self, seq_id, duration_ms=None):
        if not duration_ms:
            duration_ms = self._di2_duration_ms
        await self._run_dual_lights(
            seq_id,
            duration_ms,
            self._di2_mode,
            self._di2_100v_mode,
        )
        if self._seq_alive(seq_id):
            self._all_security_off()
            self._clear_perimeter_flag()

    async def _pattern_c(self, seq_id, duration_ms=None):
        if not duration_ms:
            duration_ms = self._di2_standalone_ms
        await self._run_dual_lights(
            seq_id,
            duration_ms,
            self._di2_standalone_24v,
            self._di2_standalone_100v,
        )
        if self._seq_alive(seq_id):
            self._all_security_off()

    async def _run_dual_lights(
        self, seq_id, duration_ms, mode_24v, mode_100v
    ):
        """24V/100V を個別モードで同時駆動。"""
        if mode_24v == "off" and mode_100v == "off":
            self.log("dual lights OFF (config)")
            return
        tasks = []
        if mode_24v != "off":
            tasks.append(
                self._drive_channel(
                    seq_id, CH_24V, duration_ms, mode_24v
                )
            )
        if mode_100v != "off":
            tasks.append(
                self._drive_channel(
                    seq_id, CH_100V, duration_ms, mode_100v
                )
            )
        if tasks:
            await asyncio.gather(*tasks)

    async def _drive_channel(
        self, seq_id, channel, duration_ms, mode
    ):
        if mode == "off":
            return
        if mode in ("fast_blink", "strobe"):
            await self._strobe_channel(seq_id, channel, duration_ms)
        elif mode == "blink":
            await self._blink_channel(
                seq_id, channel, duration_ms, 500, 500
            )
        else:
            self._set_ch(channel, True)
            await self._wait_duration(seq_id, duration_ms)
            if self._seq_alive(seq_id):
                self._set_ch(channel, False)

    async def _strobe_channel(self, seq_id, channel, duration_ms):
        end_ms = time.ticks_add(time.ticks_ms(), duration_ms)
        ch_on = False
        while self._seq_alive(seq_id):
            if time.ticks_diff(end_ms, time.ticks_ms()) <= 0:
                break
            ch_on = not ch_on
            self._set_ch(channel, ch_on)
            await asyncio.sleep_ms(
                self._strobe_on_ms if ch_on else self._strobe_off_ms
            )
        if self._seq_alive(seq_id):
            self._set_ch(channel, False)

    async def _blink_channel(
        self, seq_id, channel, duration_ms, on_ms, off_ms
    ):
        end_ms = time.ticks_add(time.ticks_ms(), duration_ms)
        ch_on = False
        while self._seq_alive(seq_id):
            if time.ticks_diff(end_ms, time.ticks_ms()) <= 0:
                break
            ch_on = not ch_on
            self._set_ch(channel, ch_on)
            await asyncio.sleep_ms(on_ms if ch_on else off_ms)
        if self._seq_alive(seq_id):
            self._set_ch(channel, False)

    async def _wait_duration(self, seq_id, duration_ms=None):
        ms = duration_ms if duration_ms else self._di1_duration_ms
        end_ms = time.ticks_add(time.ticks_ms(), ms)
        while self._seq_alive(seq_id):
            if time.ticks_diff(end_ms, time.ticks_ms()) <= 0:
                break
            await asyncio.sleep_ms(100)

    def _cancel_active(self):
        """センサー序列・手動点滅を中断。"""
        self._seq_id += 1
        if self._active_task is not None:
            try:
                self._active_task.cancel()
            except Exception:
                pass
            self._active_task = None
        if self._manual_task is not None:
            try:
                self._manual_task.cancel()
            except Exception:
                pass
            self._manual_task = None

    async def execute_vps_sensor_command(self, cmd):
        """VPS が JST 判定済みの擬似発報点灯。
        実機 RTC の昼夜誤判定では止めない。
        DO2+DO3 を維持時間後に消灯する。
        """
        parsed = parse_vps_sensor_command(
            cmd, self._di1_duration_ms
        )
        if not parsed:
            self.log("unknown sensor pulse: {}".format(cmd))
            return False
        pattern, duration_ms = parsed
        if self._chatter_blocks(None):
            self.log("silent retreat - skip sensor pulse {}".format(cmd))
            self.silence_for_chatter()
            return False
        if not self._can_run_lights():
            self.log(
                "daytime test OFF - skip sensor pulse {}".format(cmd)
            )
            return False
        self._manual_hold = False
        self.log(
            "VPS sensor pulse {} {}s DO2+DO3".format(
                pattern, duration_ms // 1000
            )
        )
        self._arm_pattern(pattern, duration_ms)
        self._start_sequence(pattern, duration_ms)
        return True

    def _arm_pattern(self, pattern, duration_ms):
        """パターンに対応する DO2/DO3 を即時 ON。"""
        if pattern == "B":
            mode_do2 = self._di2_mode
            mode_do3 = self._di2_100v_mode
        elif pattern == "C":
            mode_do2 = self._di2_standalone_24v
            mode_do3 = self._di2_standalone_100v
        else:
            mode_do2 = self._di1_mode
            mode_do3 = "steady" if mode_do2 == "strobe" else mode_do2
        self._arm_do2_do3(mode_do2, mode_do3, duration_ms)

    async def execute_manual_command(self, cmd):
        """VPS 手動命令。
        点灯時間帯インターロックを完全バイパスし、
        対象リレーへ即時 ON/OFF する。
        """
        if (
            cmd == "light_all_on"
            and self._active_task is not None
            and not self._manual_hold
        ):
            # センサー維持中の全点灯は序列を消さない。
            # ポーリング約5秒で届く light_all_on が
            # スライダー秒数の消灯を止めていた。
            self.log("sensor hold kept; skip light_all_on")
            self._arm_do2_do3("steady", "steady", self._di1_duration_ms)
            return True
        if cmd in MANUAL_ON_COMMANDS:
            self._manual_hold = True
        elif cmd in MANUAL_OFF_COMMANDS:
            self._manual_hold = False
        self._cancel_active()
        self.log("manual cmd bypass schedule: {}".format(cmd))

        if cmd == "light_24v_on":
            self._set_ch(CH_24V, True)
        elif cmd == "light_24v_off":
            self._set_ch(CH_24V, False)
        elif cmd == "light_24v_strobe":
            self._manual_task = asyncio.create_task(
                self._manual_strobe_loop(CH_24V)
            )
        elif cmd == "light_100v_on":
            self._set_ch(CH_100V, True)
        elif cmd == "light_100v_off":
            self._set_ch(CH_100V, False)
        elif cmd == "light_all_on":
            self._set_ch(CH_24V, True)
            self._set_ch(CH_100V, True)
        elif cmd == "light_all_off":
            self._all_security_off()
        else:
            self.log("unknown manual cmd: {}".format(cmd))
            return False
        return True

    async def _manual_strobe_loop(self, channel):
        """手動威嚇 — 消灯命令まで高速点滅。"""
        seq_id = self._seq_id
        ch_on = False
        try:
            while self._seq_id == seq_id:
                ch_on = not ch_on
                self._set_ch(channel, ch_on)
                await asyncio.sleep_ms(
                    self._strobe_on_ms if ch_on else self._strobe_off_ms
                )
        except asyncio.CancelledError:
            if not self._manual_hold:
                self._set_ch(channel, False)
            raise
        finally:
            if self._seq_id == seq_id:
                self._manual_task = None
