"""
全現場の判断をこの1ファイルへまとめ、現場差は設定だけで切り替える。
豊島邸・板橋自宅・Keep Rising の稼働配信には入れない。
config.py とクラウドの JSON だけで、遠近・電気錠・投光器を切り替える。
独自モジュールは import しない。板橋の 1.6 系と各現場の目標版は変えない。
"""

import gc
import time

# 卓上検証の版。1.2 系と 1.6 系の配信版には合わせない。
FIRMWARE_LOGIC_VERSION = "0.3.0"
CORE_VERSION = FIRMWARE_LOGIC_VERSION

JST_OFFSET_SEC = 32400
WDT_TIMEOUT_MS = 8000
OTA_SOCKET_TIMEOUT_SEC = 3
SOCKET_TIMEOUT_SEC = 3
DNS_TTL_MS = 6 * 60 * 60 * 1000
DNS_FAIL_LIMIT = 3
NTP_PERIOD_MS = 6 * 60 * 60 * 1000
SLEEP_SLICE_MS = 400
OTA_ENGINE = "stream"
OTA_REBOOT_FLAG = ".ota_reboot"
BOOT_WAIT_MS = 2000
BOOT_SLICE_MS = 500
DHCP_TRIES = 20
DHCP_SLICE_MS = 500
LINK_FAILS_REINIT = 5
LINK_FAILS_RESET = 10
DHCP_RECOVER_MS = 10000
RECOVER_SLICE_MS = 400
HEARTBEAT_PERIOD_MS = 300000
BLINK_MS = 500
LOCK_LIMIT_SEC = 5
ALARM_LIMIT_SEC = 180
LIGHT_LIMIT_SEC = 600
DO_COUNT = 8
UNLOCK_MS = 1000
# Waveshare W5500。別ファイルは import しない。
W5500_SPI_ID = 0
W5500_SCK = 34
W5500_MOSI = 35
W5500_MISO = 36
W5500_CS = 33
W5500_RST = 25
W5500_INT = 32
# Waveshare RP2350-POE-ETH-8DI-8RO の RO1〜RO8。
DO_GPIO = {
    1: 17,
    2: 18,
    3: 19,
    4: 20,
    5: 21,
    6: 22,
    7: 23,
    8: 24,
}
DI_GPIO = {
    1: 9,
    2: 10,
    3: 11,
    4: 12,
    5: 13,
    6: 14,
    7: 15,
    8: 16,
}
FALLBACK_IP = "192.168.1.200"
FALLBACK_MASK = "255.255.255.0"
FALLBACK_GATEWAY = "192.168.1.1"
FALLBACK_DNS = "8.8.8.8"
BOOT_ORDER = (
    "outputs_off",
    "watchdog",
    "boot_wait",
    "socket_timeout",
    "dhcp",
    "heartbeat",
)
OUTPUT_CHANNELS = (1, 2, 3, 4, 5, 6, 7, 8)
STAGE_WINDOW_DEFAULT_SEC = 60
STAGE_WINDOW_MIN_SEC = 5
STAGE_WINDOW_MAX_SEC = 300

_DNS = {}


def _role_map(overrides):
    """未指定の端子は警報上限。ファンだけ後から外す。"""
    roles = {}
    ch = 1
    while ch <= DO_COUNT:
        roles[ch] = "alarm"
        ch += 1
    for key, role in (overrides or {}).items():
        roles[int(key)] = role
    return roles


# コードは共通。端子と秒数とモードだけが現場の差になる。
PROFILES = {
    "bench": {
        "family": "bench",
        "timezone_offset_sec": JST_OFFSET_SEC,
        "debounce_ms": 50,
        "schedule_start": "18:00",
        "schedule_end": "06:00",
        "duration_sec": 30,
        "flash_sec": 15,
        "flash_enabled": False,
        "security_mode": "SILENT",
        "guard_mode": "off",
        "blink_ms": BLINK_MS,
        "di": {},
        "do": {},
        "roles": _role_map({}),
        "lock_channel": None,
        "light_channels": [],
        "flood_channels": [],
        "office_channel": None,
        "patlite_channel": None,
        "unlock_ms": UNLOCK_MS,
        "stage_window_sec": STAGE_WINDOW_DEFAULT_SEC,
        "beam_link_mode": "notify",
    },
    "toyoshima": {
        "family": "beam",
        "timezone_offset_sec": JST_OFFSET_SEC,
        "debounce_ms": 100,
        "schedule_start": "18:00",
        "schedule_end": "06:00",
        "duration_sec": 45,
        "flash_sec": 15,
        "flash_enabled": True,
        "security_mode": "2STEP",
        "guard_mode": "scheduled",
        "blink_ms": 500,
        "di": {1: "beam_far", 2: "beam_near"},
        "do": {1: "light", 2: "light", 3: "flash"},
        "roles": _role_map({1: "light", 2: "light", 3: "alarm"}),
        "lock_channel": None,
        "light_channels": [1, 2],
        "flood_channels": [],
        "office_channel": None,
        "patlite_channel": 3,
        "unlock_ms": UNLOCK_MS,
        "stage_window_sec": STAGE_WINDOW_DEFAULT_SEC,
        "beam_link_mode": "staged_steady",
    },
    "itabashi": {
        "family": "itabashi",
        "timezone_offset_sec": JST_OFFSET_SEC,
        "debounce_ms": 50,
        "schedule_start": "18:00",
        "schedule_end": "06:00",
        "duration_sec": 45,
        "flash_sec": 15,
        "flash_enabled": False,
        "security_mode": "DIRECT",
        "guard_mode": "night_only",
        "blink_ms": 250,
        "di": {1: "parking", 2: "garage"},
        "do": {1: "lock", 2: "light", 3: "light", 8: "fan"},
        "roles": _role_map({1: "lock", 2: "light", 3: "light", 8: "fan"}),
        "lock_channel": 1,
        "light_channels": [2, 3],
        "flood_channels": [],
        "office_channel": None,
        "patlite_channel": None,
        "unlock_ms": UNLOCK_MS,
        "stage_window_sec": STAGE_WINDOW_DEFAULT_SEC,
        "beam_link_mode": "staged_steady",
    },
    "keeprising": {
        "family": "keeprising",
        "timezone_offset_sec": JST_OFFSET_SEC,
        "debounce_ms": 50,
        "schedule_start": "20:00",
        "schedule_end": "06:00",
        "duration_sec": 30,
        "flash_sec": 15,
        "flash_enabled": False,
        "security_mode": "2STEP",
        "guard_mode": "away",
        "blink_ms": 250,
        "di": {
            1: "beam_far",
            2: "beam_mid",
            3: "beam_near",
            4: "unused",
        },
        "do": {1: "patlite", 2: "flood", 3: "flood", 4: "office"},
        "roles": _role_map({1: "alarm", 2: "light", 3: "light", 4: "light"}),
        "lock_channel": None,
        "light_channels": [2, 3, 4],
        "flood_channels": [2, 3],
        "office_channel": 4,
        "patlite_channel": 1,
        "unlock_ms": UNLOCK_MS,
        "stage_window_sec": STAGE_WINDOW_DEFAULT_SEC,
        "beam_link_mode": "staged_steady",
    },
}


def ticks_diff(now_ms, then_ms):
    """経過ミリ秒。実機の周回差分にも合わせる。"""
    try:
        return time.ticks_diff(now_ms, then_ms)
    except Exception:
        return int(now_ms) - int(then_ms)


def jst_clock(time_mod, offset=None):
    """UTC にオフセットを足して読む。基板の時計へは書き戻さない。"""
    off = JST_OFFSET_SEC if offset is None else int(offset)
    return time_mod.gmtime(time_mod.time() + off)


def minutes_from_utc(utc_sec, offset):
    """評価のときだけ足す。足した秒は RTC へ書かない。"""
    try:
        sec = int(utc_sec)
    except Exception:
        sec = 0
    shifted = sec + int(offset)
    return (shifted // 60) % 1440


def parse_hhmm(text, fallback):
    """HH:MM を深夜からの分にする。壊れた文字は既定の分。"""
    raw = str(text or "").strip()
    parts = raw.split(":")
    if len(parts) < 2:
        return int(fallback)
    try:
        hour = int(parts[0])
        minute = int(parts[1][:2])
    except Exception:
        return int(fallback)
    if hour < 0 or hour > 23 or minute < 0 or minute > 59:
        return int(fallback)
    return hour * 60 + minute


def format_hhmm(minutes):
    """内部の分を画面と同じ HH:MM に戻す。"""
    value = int(minutes) % 1440
    return "{:02d}:{:02d}".format(value // 60, value % 60)


def minutes_in_window(now_min, start_min, end_min):
    """日をまたぐ時間帯を含む。終了分は含めない。"""
    now_min = int(now_min) % 1440
    start_min = int(start_min) % 1440
    end_min = int(end_min) % 1440
    if start_min == end_min:
        return True
    if start_min < end_min:
        return start_min <= now_min < end_min
    return now_min >= start_min or now_min < end_min


def clamp_duration_sec(raw, fallback=30):
    """点灯秒は 5 秒から 180 秒。Keep Rising のスライダーと同じ。"""
    try:
        sec = int(raw)
    except Exception:
        return int(fallback)
    if sec < 5:
        return 5
    if sec > 180:
        return 180
    return sec


def clamp_light_sec(raw, fallback=45):
    """防犯ライトは 1 秒から 600 秒。上限は通電リミッターと同じ。"""
    try:
        sec = int(raw)
    except Exception:
        return int(fallback)
    if sec < 1:
        return 1
    if sec > LIGHT_LIMIT_SEC:
        return LIGHT_LIMIT_SEC
    return sec


def clamp_stage_window_sec(raw, fallback=STAGE_WINDOW_DEFAULT_SEC):
    """DI2 から DI3 までの秒。5 秒から 300 秒に収める。"""
    try:
        sec = int(raw)
    except Exception:
        return int(fallback)
    if sec < STAGE_WINDOW_MIN_SEC:
        return STAGE_WINDOW_MIN_SEC
    if sec > STAGE_WINDOW_MAX_SEC:
        return STAGE_WINDOW_MAX_SEC
    return sec


def normalize_mode(raw):
    """投光器は点灯か点滅だけを受け付ける。"""
    text = str(raw or "").strip().lower()
    if text == "blink":
        return "blink"
    return "steady"


def normalize_beam_mode(raw):
    """段階点灯、威嚇点滅、全警戒、通知のみ。"""
    text = str(raw or "").strip().lower()
    if text in ("staged_blink", "blink", "threat", "two_stage_blink"):
        return "staged_blink"
    if text in ("full", "direct", "immediate"):
        return "full"
    if text in ("notify", "silent", "notify_only"):
        return "notify"
    return "staged_steady"


def normalize_guard_mode(raw):
    """away はフル連動。home は通知のみ。disarmed は停止。"""
    text = str(raw or "away").strip().lower()
    if text in ("disarmed", "off", "stop"):
        return "disarmed"
    if text in ("home", "notify", "notify_only"):
        return "notify"
    return "away"


def canon_security_mode(raw):
    """2STEP / DIRECT / SILENT は大文字。威嚇点滅は two_stage_blink。"""
    text = str(raw or "").strip()
    if not text:
        return ""
    upper = text.upper()
    if upper in ("2STEP", "DIRECT", "SILENT"):
        return upper
    if upper in ("TWO_STAGE_BLINK", "STAGED_BLINK"):
        return "two_stage_blink"
    if text == "two_stage_blink":
        return text
    return ""


def truthy_flag(raw):
    """昼間連動テストの ON。未設定の文字は OFF とみなす。"""
    if raw is True or raw == 1:
        return True
    if raw is False or raw == 0:
        return False
    text = str(raw or "").strip().lower()
    return text in ("1", "true", "on", "yes")


def coerce_rules(raw):
    """dict、JSON 文字列、config モジュールを同じ辞書にする。"""
    if raw is None:
        return None
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        try:
            import json

            parsed = json.loads(raw)
        except Exception:
            return None
        if isinstance(parsed, dict):
            return parsed
        return None
    mapped = (
        ("SITE_PROFILE", "siteProfile"),
        ("SCHEDULE_START", "scheduleStart"),
        ("SCHEDULE_END", "scheduleEnd"),
        ("DURATION_SEC", "durationSec"),
        ("BEAM_LINK_MODE", "beamLinkMode"),
        ("STAGE_WINDOW_SEC", "stageWindowSec"),
        ("TIMEZONE_OFFSET_SEC", "timezoneOffsetSec"),
        ("DI_DEBOUNCE_MS", "diConfirmMs"),
        ("SECURITY_MODE", "security_mode"),
        ("CHANNEL_ROLE", "channelRole"),
        ("FLOOD_CHANNELS", "floodChannels"),
        ("OTA_CHANNEL", "otaChannel"),
    )
    rules = {}
    for src, dst in mapped:
        if hasattr(raw, src):
            rules[dst] = getattr(raw, src)
    return rules


def force_outputs_off(write_do):
    """通信より前に DO1 から DO8 を 0 にする。"""
    for channel in range(1, DO_COUNT + 1):
        write_do(channel, 0)


def arm_ota_socket(socket_mod, seconds=None):
    """待ちは 3 秒以下。8 秒の WDT には届かせない。"""
    sec = OTA_SOCKET_TIMEOUT_SEC if seconds is None else int(seconds)
    if sec < 2:
        sec = 2
    if sec > 3:
        sec = 3
    socket_mod.setdefaulttimeout(sec)
    return sec


def sleep_slices(total_ms, kick, sleep_ms, slice_ms=None):
    """1 秒以上まとめない。400ms ごとに給餌してから寝る。"""
    left = int(total_ms)
    step = SLEEP_SLICE_MS if slice_ms is None else int(slice_ms)
    if step < 200:
        step = 200
    if step > 500:
        step = 500
    while left > 0:
        kick()
        chunk = step if left > step else left
        sleep_ms(chunk)
        left -= chunk
    kick()


def dns_lookup(host, now_ms, resolve):
    """TTL は 6 時間。失敗が 3 回続くまでメモリの答えを使う。"""
    row = _DNS.get(host)
    if row and int(row.get("fails", 0)) < DNS_FAIL_LIMIT:
        age = int(now_ms) - int(row.get("at", 0))
        if row.get("ip") and 0 <= age < DNS_TTL_MS:
            return row["ip"]
    ip = resolve(host)
    _DNS[host] = {"ip": ip, "at": int(now_ms), "fails": 0}
    return ip


def dns_fail(host):
    """連続 3 回でキャッシュを捨て、次の名前解決をやり直す。"""
    row = _DNS.get(host)
    if row is None:
        _DNS[host] = {"ip": None, "at": 0, "fails": 1}
        return 1
    fails = int(row.get("fails", 0)) + 1
    row["fails"] = fails
    if fails >= DNS_FAIL_LIMIT:
        _DNS.pop(host, None)
    return fails


def close_and_collect(close, collect):
    """ソケットを閉じてから GC する。閉じ忘れで給餌が止まらない。"""
    try:
        close()
    finally:
        collect()


def clear_dns():
    """テスト用。通常ループでは呼ばない。"""
    _DNS.clear()


def ntp_due(last_ms, now_ms):
    """起動時と、その後は 6 時間ごとに時刻を合わせる。"""
    if last_ms is None:
        return True
    return int(now_ms) - int(last_ms) >= NTP_PERIOD_MS


def mark_ota_reboot(write_text):
    """置換の直前に旗を書く。次回の起動理由は OTA になる。"""
    write_text(OTA_REBOOT_FLAG, "1")


def reset_reason(flag_exists, machine_cause):
    """旗があれば WDT より先に OTA。旗は回数へ入れない。"""
    if flag_exists:
        return "OTA"
    cause = str(machine_cause or "").strip()
    if not cause:
        return "UNKNOWN"
    return cause


def version_query(site, version, channel="staging"):
    """心拍の更新確認。force は付けない。卓上は staging。"""
    return (
        "/api/firmware/{}/version?channel={}"
        "&firmware_version={}&ota_engine={}"
    ).format(site, channel, version, OTA_ENGINE)


def ota_file_plan(body):
    """更新が無い、または force の応答は配らない。config.py は捨てる。"""
    if not isinstance(body, dict):
        return []
    if body.get("force") is True:
        return []
    if not body.get("update_required") and not body.get("has_ota_update"):
        return []
    skip = set()
    for name in body.get("skipFiles") or []:
        skip.add(str(name))
    skip.add("config.py")
    names = []
    for name in body.get("files") or []:
        text = str(name).replace("\\", "/")
        base = text.split("/")[-1]
        if base == "config.py" or text in skip:
            continue
        names.append(text)
    return names


def new_path(name):
    """受信中の名前。構文が通るまで本番のファイルは触らない。"""
    text = str(name)
    if text.endswith(".py"):
        return text[:-3] + "_new.py"
    return text + ".new"


def backup_path(name):
    """起動に失敗したとき戻す控え。config は作らない。"""
    text = str(name)
    if text.endswith(".py"):
        return text[:-3] + "_backup.py"
    return text + ".bak"


def commit_downloaded(name, text, store, compile_source):
    """構文が通ってから退避し、旗を書いて差し替える。"""
    norm = str(name).replace("\\", "/")
    if norm == "config.py" or norm.endswith("/config.py"):
        return "skip"
    staged = new_path(norm)
    try:
        compile_source(text, staged)
    except Exception:
        return "bad"
    store[staged] = text
    if norm in store:
        store[backup_path(norm)] = store[norm]
    store[norm] = text
    store[OTA_REBOOT_FLAG] = "1"
    if staged in store:
        del store[staged]
    return "ok"


def boot_wait(kick, sleep_ms, total_ms=None, slice_ms=None):
    """起動後 2 秒を 500ms に割る。一括の sleep では WDT を止める。"""
    left = BOOT_WAIT_MS if total_ms is None else int(total_ms)
    step = BOOT_SLICE_MS if slice_ms is None else int(slice_ms)
    if step < 1:
        step = 1
    if step > 500:
        step = 500
    while left > 0:
        kick()
        chunk = step if left > step else left
        sleep_ms(chunk)
        left -= chunk
    kick()


def note_link_result(fails, ok):
    """通信の連続失敗を数える。5 回で再初期化、10 回で再起動。"""
    if ok:
        return 0, "ok"
    count = int(fails) + 1
    if count >= LINK_FAILS_RESET:
        return count, "reset"
    if count == LINK_FAILS_REINIT:
        return count, "reinit"
    return count, "wait"


def recover_nic(
    nic, kick, sleep_ms, pulse_rst, start_dhcp, dhcp_ready, apply_static
):
    """RST のあと DHCP を 10 秒。400ms ごとに給餌し、ダメなら固定 IP。"""
    pulse_rst()
    if nic is not None:
        try:
            nic.active(False)
        except Exception:
            pass
    kick()
    sleep_slices(RECOVER_SLICE_MS, kick, sleep_ms, RECOVER_SLICE_MS)
    if nic is not None:
        try:
            nic.active(True)
        except Exception:
            pass
    kick()
    try:
        start_dhcp()
    except Exception:
        pass
    left = DHCP_RECOVER_MS
    while left > 0:
        kick()
        try:
            if dhcp_ready():
                return "dhcp"
        except Exception:
            pass
        step = RECOVER_SLICE_MS if left > RECOVER_SLICE_MS else left
        if step > 500:
            step = 500
        if step < 1:
            step = 1
        sleep_ms(step)
        left -= step
    kick()
    try:
        apply_static()
    except Exception:
        return "down"
    return "static"


def bring_up_network(try_dhcp, apply_static, kick, sleep_ms):
    """DHCP を細切れに試し、失敗したら予備の固定 IP へ戻す。"""
    for _index in range(DHCP_TRIES):
        kick()
        try:
            if try_dhcp():
                return "dhcp"
        except Exception:
            pass
        sleep_ms(DHCP_SLICE_MS)
    kick()
    apply_static()
    return "static"


def heartbeat_due(last_ms, now_ms):
    """初回は 0 秒。以降は 5 分。センサが無くても給餌は戻る。"""
    if last_ms is None:
        return True
    return int(now_ms) - int(last_ms) >= HEARTBEAT_PERIOD_MS


def lan_flap_seconds(elapsed_ms):
    """10秒未満は報告しない。
    切断秒は整数。Flashへは書かない。
    """
    if elapsed_ms is None:
        return None
    elapsed = int(elapsed_ms)
    if elapsed < 0:
        elapsed = 0
    if elapsed < 10000:
        return None
    return int(elapsed // 1000)


def observe_lan_link(was_up, down_ms, link_up, now_ms, elapsed_ms=None):
    """一度上がったリンクの切断開始を覚える。
    復帰が10秒以上なら切断秒を返す。
    値はメモリだけ。Flashへは書かない。
    """
    now = int(now_ms)
    if not link_up:
        if was_up and down_ms is None:
            return True, now, None
        return bool(was_up), down_ms, None
    if down_ms is None:
        return True, None, None
    if elapsed_ms is None:
        elapsed_ms = now - int(down_ms)
    sec = lan_flap_seconds(elapsed_ms)
    return True, None, sec


def attach_lan_flap(payload, disconnect_sec):
    """10秒以上の瞬断を心拍へ載せる。"""
    if payload is None:
        payload = {}
    sec = lan_flap_seconds(int(disconnect_sec) * 1000)
    if sec is None:
        return payload
    payload["event"] = "lan_flap"
    payload["lan_flap"] = True
    payload["disconnect_sec"] = int(sec)
    return payload


def build_heartbeat(boot_ms, now_ms, reason, board_temp):
    """稼働秒、起動理由、盤内温度、ストリーム更新。force は入れない。"""
    diff = int(now_ms) - int(boot_ms)
    if diff < 0:
        diff = 0
    return {
        "uptime_sec": int(diff / 1000),
        "reset_reason": reason or "UNKNOWN",
        "board_temp": board_temp,
        "ota_engine": OTA_ENGINE,
        "firmware_version": FIRMWARE_LOGIC_VERSION,
    }


def celsius_from_reading(reading):
    """RP2350 内蔵温度の換算。範囲外は送らない。"""
    temp = round(27 - (float(reading) - 0.706) / 0.001721, 1)
    if temp < -40 or temp > 125:
        return None
    return temp


class OutputLimiter:
    """種類ごとの連続 ON 上限。ファンは None で切らない。"""

    def __init__(self, roles=None):
        self.roles = _role_map({})
        if roles:
            for key, role in roles.items():
                self.roles[int(key)] = role
        self.since = {}
        self.held = set()

    def limit_ms(self, channel):
        role = self.roles.get(int(channel), "alarm")
        table = {
            "lock": LOCK_LIMIT_SEC,
            "alarm": ALARM_LIMIT_SEC,
            "light": LIGHT_LIMIT_SEC,
            "fan": None,
        }
        sec = table.get(role, ALARM_LIMIT_SEC)
        if sec is None:
            return None
        return int(sec) * 1000

    def allow(self, channel, on, now_ms):
        """上限に達したら False。切るまで、その端子は再点灯しない。"""
        ch = int(channel)
        if not on:
            self.since.pop(ch, None)
            self.held.discard(ch)
            return False
        if ch in self.held:
            return False
        if ch not in self.since:
            self.since[ch] = int(now_ms)
        cap = self.limit_ms(ch)
        if cap is None:
            return True
        if int(now_ms) - int(self.since[ch]) >= cap:
            self.held.add(ch)
            self.since.pop(ch, None)
            return False
        return True


class BeamWindow:
    """遠近の DO1・DO2 はスライダー秒。点滅の終わりは必ず 0。"""

    def __init__(self):
        self.mode = "SILENT"
        self.light_ms = 5000
        self.flash_ms = 15000
        self.flash_enabled = False
        self.started = None
        self.flash_started = None
        self.shape = "off"
        self.far_open = False

    def configure(self, mode, light_sec, flash_sec=15, flash_enabled=False):
        """秒数を変えても開始時刻は残す。短い指定は走っている窓を縮める。"""
        self.mode = str(mode or "SILENT")
        self.light_ms = int(light_sec) * 1000
        self.flash_ms = int(flash_sec) * 1000
        self.flash_enabled = bool(flash_enabled)
        if self.mode == "SILENT":
            self.shape = "off"
            self.far_open = False
            self.flash_started = None

    def trigger(self, di, now_ms):
        """DI1 は遠、DI2 は近。通知のみはどの端子も動かさない。"""
        if self.mode == "SILENT":
            self.shape = "off"
            self.started = None
            self.flash_started = None
            self.far_open = False
            return
        staged = bool(self.far_open) and int(di) == 2
        self.started = int(now_ms)
        self.shape = self._shape(int(di), staged)
        if self._wants_flash(self.shape):
            self.flash_started = int(now_ms)
        else:
            self.flash_started = None
        self.far_open = int(di) == 1

    def _shape(self, di, staged):
        if di == 1:
            if self.mode == "2STEP":
                return "far_do1"
            if self.mode == "two_stage_blink":
                return "far_blink"
            return "direct_far"
        if self.mode == "two_stage_blink" and staged:
            return "near_blink"
        if self.mode == "2STEP" and staged:
            return "near_flash"
        if self.mode == "DIRECT" and staged:
            return "direct_flash"
        return "alone"

    def _wants_flash(self, shape):
        if not self.flash_enabled:
            return False
        return shape in ("near_flash", "near_blink", "direct_flash", "direct_far")

    def _elapsed(self, now_ms):
        if self.started is None:
            return None
        return int(now_ms) - int(self.started)

    def _light_alive(self, now_ms):
        elapsed = self._elapsed(now_ms)
        if elapsed is None:
            return False
        return elapsed < self.light_ms

    def _flash_alive(self, now_ms):
        if self.flash_started is None or not self.flash_enabled:
            return False
        return int(now_ms) - int(self.flash_started) < self.flash_ms

    def _blink_level(self, now_ms):
        elapsed = self._elapsed(now_ms) or 0
        if elapsed < 0:
            elapsed = 0
        if (elapsed // BLINK_MS) % 2 == 0:
            return 1
        return 0

    def levels(self, now_ms):
        """DO1, DO2, DO3。時間到達でライトは 0。フラッシュは別秒。"""
        if self.mode == "SILENT" or self.shape == "off":
            return (0, 0, 0)
        light_on = self._light_alive(now_ms)
        flash_on = self._flash_alive(now_ms)
        if not light_on:
            if not flash_on:
                self.far_open = False
            return (0, 0, 1 if flash_on else 0)
        flash = 1 if flash_on else 0
        if self.shape == "far_blink":
            level = self._blink_level(now_ms)
            return (level, 0, 0)
        if self.shape == "near_blink":
            level = self._blink_level(now_ms)
            return (level, level, flash)
        if self.shape == "far_do1":
            return (1, 0, 0)
        if self.shape == "alone":
            return (1, 1, 0)
        return (1, 1, flash)

    def next_wait_ms(self, now_ms):
        """待ちは 500ms 以下。メインループへ戻して給餌する。"""
        if self.mode == "SILENT" or self.shape == "off":
            return 200
        waits = [200]
        elapsed = self._elapsed(now_ms)
        if self._light_alive(now_ms):
            remain = self.light_ms - elapsed
            waits.append(remain)
            if self.shape in ("far_blink", "near_blink"):
                into = elapsed % BLINK_MS
                waits.append(BLINK_MS - into)
        if self._flash_alive(now_ms):
            waits.append(
                self.flash_ms - (int(now_ms) - int(self.flash_started))
            )
        step = min(waits)
        if step < 1:
            step = 1
        if step > 500:
            step = 500
        return int(step)


class DiDebouncer:
    """安定するまで立上りを出さない。起動時の接点は無視する。"""

    def __init__(self, confirm_ms):
        self.confirm_ms = int(confirm_ms)
        self.stable = {}
        self.candidate = {}
        self.since = {}
        self.seeded = {}

    def seed(self, channel, active, now_ms):
        """起動時の接点は通知も出力もしない。"""
        ch = int(channel)
        self.stable[ch] = bool(active)
        self.candidate[ch] = bool(active)
        self.since[ch] = int(now_ms)
        self.seeded[ch] = True

    def update(self, channel, active, now_ms):
        """安定後の新しい値。変化なしは None。下限は 50ms。"""
        ch = int(channel)
        active = bool(active)
        now_ms = int(now_ms)
        need = self.confirm_ms
        if need < 50:
            need = 50
        if not self.seeded.get(ch):
            self.seed(ch, active, now_ms)
            return None
        prev = bool(self.stable.get(ch, False))
        if active == prev:
            cand = self.candidate.get(ch)
            since = self.since.get(ch, now_ms)
            if (
                cand is not None
                and bool(cand) != prev
                and ticks_diff(now_ms, since) < need
            ):
                book = getattr(self, "chatter_abort", None)
                if book is None:
                    book = {}
                    self.chatter_abort = book
                book[ch] = now_ms
            self.candidate[ch] = active
            self.since[ch] = now_ms
            return None
        if self.candidate.get(ch) != active:
            cand = self.candidate.get(ch)
            since = self.since.get(ch, now_ms)
            if (
                cand is not None
                and bool(cand) != prev
                and ticks_diff(now_ms, since) < need
            ):
                book = getattr(self, "chatter_abort", None)
                if book is None:
                    book = {}
                    self.chatter_abort = book
                book[ch] = now_ms
            self.candidate[ch] = active
            self.since[ch] = now_ms
            return None
        if ticks_diff(now_ms, self.since.get(ch, now_ms)) < need:
            return None
        self.stable[ch] = active
        return active


# --- chatter guard inline ---
# lib/tisly_chatter_guard.py と同じ判定。
# このファイルは独自モジュールを import しない。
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

class CoreEngine:
    """1 つのループで 3 現場を持つ。切替はプロファイル名だけ。"""

    def __init__(self, profile_name="bench"):
        self.beam = BeamWindow()
        self._bind(profile_name)

    def _bind(self, profile_name):
        key = str(profile_name or "bench").strip().lower()
        if key not in PROFILES:
            key = "bench"
        src = PROFILES[key]
        self.profile_name = key
        self.family = src["family"]
        self.timezone_offset_sec = int(src["timezone_offset_sec"])
        self.duration_sec = int(src["duration_sec"])
        self.flash_sec = int(src["flash_sec"])
        self.flash_enabled = bool(src["flash_enabled"])
        self.security_mode = src["security_mode"]
        self.guard_mode = src["guard_mode"]
        self.blink_ms = int(src["blink_ms"])
        self.di_names = dict(src["di"])
        self.do_names = dict(src["do"])
        self.roles = dict(src["roles"])
        self.lock_channel = src["lock_channel"]
        self.light_channels = list(src["light_channels"])
        self.flood_channels = list(src["flood_channels"])
        self.office_channel = src["office_channel"]
        self.patlite_channel = src["patlite_channel"]
        self.unlock_ms = int(src["unlock_ms"])
        self.stage_window_sec = int(src["stage_window_sec"])
        self.beam_mode = src["beam_link_mode"]
        self.schedule_start = parse_hhmm(src["schedule_start"], 18 * 60)
        self.schedule_end = parse_hhmm(src["schedule_end"], 6 * 60)
        self.security_paused = False
        self.daytime_relay = False
        self.patlite_threat = True
        self._ntp_ready = False
        self._server_jst = None
        self._server_jst_ms = 0
        self.debouncer = DiDebouncer(src["debounce_ms"])
        self.chatter = ChatterGuard()
        self.limiter = OutputLimiter(self.roles)
        self.hold_until = {ch: None for ch in OUTPUT_CHANNELS}
        self.force_until = {ch: None for ch in OUTPUT_CHANNELS}
        self.manual_latch = {ch: False for ch in OUTPUT_CHANNELS}
        self.styles = {}
        for ch in self.flood_channels:
            self.styles[int(ch)] = "steady"
        self.inputs = {}
        self.di2_rise_ms = None
        self.last_levels = {}
        self._sync_beam()

    def _flood_set(self):
        return set(int(ch) for ch in self.flood_channels)

    def _sync_beam(self):
        self.beam.configure(
            self.security_mode,
            self.duration_sec,
            self.flash_sec,
            self.flash_enabled,
        )

    def assignments(self):
        """テストと画面が読む端子表。GPIO は基板共通の番号。"""
        return {
            "profile": self.profile_name,
            "family": self.family,
            "di": dict(self.di_names),
            "do": dict(self.do_names),
            "gpio": dict(DO_GPIO),
            "di_gpio": dict(DI_GPIO),
            "debounce_ms": self.debouncer.confirm_ms,
            "duration_sec": self.duration_sec,
            "flash_sec": self.flash_sec,
            "schedule_start": format_hhmm(self.schedule_start),
            "schedule_end": format_hhmm(self.schedule_end),
            "timezone_offset_sec": self.timezone_offset_sec,
            "roles": dict(self.roles),
            "lock_channel": self.lock_channel,
            "light_channels": list(self.light_channels),
            "flood_channels": list(self.flood_channels),
            "office_channel": self.office_channel,
            "patlite_channel": self.patlite_channel,
            "unlock_ms": self.unlock_ms,
            "blink_ms": self.blink_ms,
        }

    def apply_cloud(self, raw):
        """クラウド JSON と config の差分だけを上書きする。"""
        rules = coerce_rules(raw)
        if not isinstance(rules, dict):
            return False
        name = rules.get("siteProfile", rules.get("profile"))
        if name and str(name).strip().lower() != self.profile_name:
            self._bind(str(name).strip().lower())
        if "timezoneOffsetSec" in rules:
            try:
                self.timezone_offset_sec = int(rules.get("timezoneOffsetSec"))
            except Exception:
                pass
        if self.family == "keeprising":
            self._apply_keeprising(rules)
            return True
        self._apply_common(rules)
        return True

    def apply_rules(self, rules):
        """Keep Rising 既存テストと同じ入口。中身は apply_cloud。"""
        return self.apply_cloud(rules)

    def _apply_common(self, rules):
        if "scheduleStart" in rules or "light_start" in rules:
            self.schedule_start = parse_hhmm(
                rules.get("scheduleStart", rules.get("light_start")),
                self.schedule_start,
            )
        if "scheduleEnd" in rules or "light_end" in rules:
            self.schedule_end = parse_hhmm(
                rules.get("scheduleEnd", rules.get("light_end")),
                self.schedule_end,
            )
        if "light_duration_sec" in rules or "durationSec" in rules:
            raw = rules.get("light_duration_sec", rules.get("durationSec"))
            self.duration_sec = clamp_light_sec(raw, self.duration_sec)
        elif "di1DurationMs" in rules:
            try:
                self.duration_sec = clamp_light_sec(
                    int(rules.get("di1DurationMs")) // 1000,
                    self.duration_sec,
                )
            except Exception:
                pass
        if "flash_duration_sec" in rules:
            self.flash_sec = clamp_light_sec(
                rules.get("flash_duration_sec"), self.flash_sec
            )
        if "flash_enabled" in rules:
            self.flash_enabled = truthy_flag(rules.get("flash_enabled"))
        mode = canon_security_mode(
            rules.get("security_mode", rules.get("securityMode", ""))
        )
        if mode:
            self.security_mode = mode
        guard = str(rules.get("guardMode", "") or "")
        if guard in ("always", "night_only", "scheduled", "off"):
            self.guard_mode = guard
        if "securityPaused" in rules:
            self.security_paused = truthy_flag(rules.get("securityPaused"))
        self._take_daytime_flag(rules)
        self._take_jst(rules)
        self._take_roles(rules)
        if "diConfirmMs" in rules:
            try:
                confirm = int(rules.get("diConfirmMs"))
            except Exception:
                confirm = self.debouncer.confirm_ms
            if 20 <= confirm <= 500:
                self.debouncer.confirm_ms = confirm
        self._sync_beam()

    def _apply_keeprising(self, rules):
        """決定済みの設定だけを現地ルールへ写す。心拍の再送では消さない。"""
        self.schedule_start = parse_hhmm(
            rules.get("scheduleStart"), self.schedule_start
        )
        self.schedule_end = parse_hhmm(
            rules.get("scheduleEnd"), self.schedule_end
        )
        self.duration_sec = clamp_duration_sec(
            rules.get("durationSec"), self.duration_sec
        )
        if "guardMode" in rules:
            next_mode = normalize_guard_mode(rules.get("guardMode"))
            if next_mode != "away":
                for ch in OUTPUT_CHANNELS:
                    self.hold_until[ch] = None
            self.guard_mode = next_mode
        self._take_daytime_flag(rules)
        if "patliteThreatEnabled" in rules:
            self.patlite_threat = truthy_flag(
                rules.get("patliteThreatEnabled")
            )
        self._take_jst(rules)
        mode_raw = None
        if "beamLinkMode" in rules:
            mode_raw = rules.get("beamLinkMode")
        elif "beamMode" in rules:
            mode_raw = rules.get("beamMode")
        if mode_raw is not None:
            next_mode = normalize_beam_mode(mode_raw)
            if next_mode == "notify" and self.beam_mode != "notify":
                for ch in OUTPUT_CHANNELS:
                    self.hold_until[ch] = None
                    self.force_until[ch] = None
            self.beam_mode = next_mode
        window = None
        if "stageWindowSec" in rules:
            window = rules.get("stageWindowSec")
        elif "di2ToDi3Sec" in rules:
            window = rules.get("di2ToDi3Sec")
        if window is not None:
            self.stage_window_sec = clamp_stage_window_sec(
                window, self.stage_window_sec
            )
        if "floodChannels" in rules:
            self.flood_channels = []
            for ch in rules.get("floodChannels") or []:
                try:
                    self.flood_channels.append(int(ch))
                except Exception:
                    continue
            for ch in self.flood_channels:
                if ch not in self.styles:
                    self.styles[ch] = "steady"
        self._take_roles(rules)

    def _take_daytime_flag(self, rules):
        if "daytimeRelayTest" in rules:
            self.daytime_relay = truthy_flag(rules.get("daytimeRelayTest"))
        elif "daytime_test_mode" in rules:
            self.daytime_relay = truthy_flag(rules.get("daytime_test_mode"))
        elif "force_relay_test" in rules:
            self.daytime_relay = truthy_flag(rules.get("force_relay_test"))

    def _take_jst(self, rules):
        if "jstMinutes" in rules or "jst_minutes" in rules:
            self.note_server_jst(
                rules.get("jstMinutes", rules.get("jst_minutes"))
            )

    def _take_roles(self, rules):
        raw = rules.get("channelRole")
        if not isinstance(raw, dict):
            return
        for key, role in raw.items():
            try:
                self.roles[int(key)] = role
            except Exception:
                continue
        self.limiter.roles = dict(self.roles)

    def note_server_jst(self, minutes):
        """NTP 前の日本時間。基板の時計は変えない。"""
        try:
            value = int(minutes)
        except Exception:
            return
        if value < 0 or value > 1439:
            return
        self._server_jst = value
        try:
            self._server_jst_ms = time.ticks_ms()
        except Exception:
            self._server_jst_ms = 0

    def jst_minutes(self, utc_sec):
        """昼夜は日本時間。加算は評価のときだけ。不明なら None。"""
        if self._ntp_ready:
            try:
                utc_sec = int(time.time())
            except Exception:
                utc_sec = 0
            return minutes_from_utc(utc_sec, self.timezone_offset_sec)
        if self._server_jst is not None:
            elapsed = 0
            try:
                elapsed = ticks_diff(time.ticks_ms(), self._server_jst_ms)
            except Exception:
                elapsed = 0
            if elapsed < 0:
                elapsed = 0
            return (self._server_jst + int(elapsed / 60000)) % 1440
        if utc_sec is None:
            return None
        return minutes_from_utc(utc_sec, self.timezone_offset_sec)

    def schedule_open(self, utc_sec):
        """時刻不明のときは連動を止めない。終了分ちょうどは外。"""
        now_min = self.jst_minutes(utc_sec)
        if now_min is None:
            return True
        return minutes_in_window(
            now_min, self.schedule_start, self.schedule_end
        )

    def _lights_allowed(self, open_now):
        """夜間はテストを見ずに点ける。日中だけ昼間テストを見る。"""
        if self.security_paused:
            return False
        if self.guard_mode == "off":
            return False
        if open_now:
            return True
        return bool(self.daytime_relay)

    def outputs_allowed(self, open_now):
        """警戒 ON かつ通知のみ以外。昼はテスト中だけ出力する。"""
        if self.beam_mode == "notify":
            return False
        if self.guard_mode != "away":
            return False
        if open_now:
            return True
        return bool(self.daytime_relay)

    def seed_inputs(self, levels, now_ms):
        """今の接点を基準にし、起動発報を出さない。"""
        channels = list(self.di_names.keys()) or [1, 2, 3, 4]
        for ch in channels:
            active = bool((levels or {}).get(ch, False))
            self.debouncer.seed(ch, active, now_ms)
            self.inputs[ch] = active

    def _still(self, until, now_ms):
        """保持時刻が未来なら点灯中。ちょうどそのミリ秒では消す。"""
        if until is None:
            return False
        return ticks_diff(int(until), int(now_ms)) > 0

    def _cut_if_limited(self, ch, logical, now_ms):
        """論理 ON のあいだだけ数える。点滅の消灯相では数を戻さない。"""
        if not logical:
            self.limiter.allow(ch, False, now_ms)
            return False
        if self.limiter.allow(ch, True, now_ms):
            return True
        self.hold_until[ch] = None
        self.force_until[ch] = None
        self.manual_latch[ch] = False
        return False

    def _di2_fresh(self, now_ms):
        """DI2 から指定秒以内なら段階侵入。境界のミリ秒は含む。"""
        stamp = self.di2_rise_ms
        if stamp is None:
            return False
        limit = int(self.stage_window_sec) * 1000
        elapsed = ticks_diff(int(now_ms), int(stamp))
        return elapsed >= 0 and elapsed <= limit

    def plan_for(self, channel, now_ms):
        """立上り 1 回分。要素は端子と、steady か blink。"""
        try:
            ch = int(channel)
        except Exception:
            return []
        if ch == 2:
            self.di2_rise_ms = int(now_ms)
        mode = self.beam_mode
        if mode == "notify" or ch not in (1, 2, 3):
            return []
        pat = self.patlite_channel
        floods = list(self.flood_channels)
        office = self.office_channel
        if mode == "full":
            plan = []
            if pat is not None:
                plan.append((pat, "steady"))
            for num in floods:
                plan.append((int(num), "steady"))
            if office is not None:
                plan.append((office, "steady"))
            return plan
        flood_style = "blink" if mode == "staged_blink" else "steady"
        if ch == 1:
            if pat is None:
                return []
            return [(pat, "steady")]
        if ch == 2:
            plan = []
            if pat is not None:
                plan.append((pat, "steady"))
            for num in floods:
                plan.append((int(num), flood_style))
            return plan
        if self._di2_fresh(now_ms):
            plan = []
            if pat is not None:
                plan.append((pat, "steady"))
            for num in floods:
                plan.append((int(num), flood_style))
            if office is not None:
                plan.append((office, "steady"))
            return plan
        return [(int(num), "steady") for num in floods]

    def _respect_patlite(self, plan):
        """威嚇連動が OFF ならパトライトを外す。手動の強制は通さない。"""
        if self.patlite_threat:
            return plan
        kept = []
        for row in plan or []:
            num = row[0] if isinstance(row, (list, tuple)) else row
            try:
                if int(num) == int(self.patlite_channel):
                    continue
            except Exception:
                pass
            kept.append(row)
        return kept

    def release(self, channels):
        """指定した端子の保持と強制を切る。"""
        for ch in channels or []:
            try:
                num = int(ch)
            except Exception:
                continue
            if num not in self.hold_until:
                continue
            self.hold_until[num] = None
            self.force_until[num] = None
            self.manual_latch[num] = False

    def arm(self, channels, now_ms, force=False, duration_sec=None, style_any=False):
        """計画した端子を点灯秒だけ保持する。未知の端子は捨てる。"""
        sec = clamp_duration_sec(
            self.duration_sec if duration_sec is None else duration_sec,
            self.duration_sec,
        )
        until = int(now_ms) + sec * 1000
        armed = []
        floods = self._flood_set()
        for ch in channels:
            style = "steady"
            if isinstance(ch, (list, tuple)):
                if len(ch) < 1:
                    continue
                raw = ch[0]
                if len(ch) >= 2:
                    style = normalize_mode(ch[1])
            else:
                raw = ch
            try:
                num = int(raw)
            except Exception:
                continue
            if num not in self.hold_until:
                continue
            self.hold_until[num] = until
            if num in floods or style_any:
                self.styles[num] = style
            if force:
                self.force_until[num] = until
            armed.append(num)
        return armed

    def _event(self, channel, active, schedule_open, outputs):
        return {
            "di": int(channel),
            "active": bool(active),
            "scheduleOpen": bool(schedule_open),
            "outputs": list(outputs),
            "profile": self.profile_name,
        }

    def poll_inputs(self, levels, now_ms, utc_sec):
        """立上りだけをイベントにする。出力の判断はここで終える。"""
        if self.family == "keeprising":
            return self._poll_keeprising(levels, now_ms, utc_sec)
        if self.family == "itabashi":
            return self._poll_itabashi(levels, now_ms, utc_sec)
        if self.family == "beam":
            return self._poll_beam(levels, now_ms, utc_sec)
        return []

    def _poll_keeprising(self, levels, now_ms, utc_sec):
        events = []
        open_now = self.schedule_open(utc_sec)
        mode = self.guard_mode
        for ch in (1, 2, 3, 4):
            active = bool((levels or {}).get(ch, False))
            changed = self.debouncer.update(ch, active, now_ms)
            if changed is None:
                continue
            self.inputs[ch] = bool(changed)
            if mode == "disarmed":
                continue
            outputs = []
            if changed:
                plan = self._respect_patlite(self.plan_for(ch, now_ms))
                if self.outputs_allowed(open_now):
                    outputs = self.arm(plan, now_ms, False)
            events.append(self._event(ch, bool(changed), open_now, outputs))
        return events

    def _poll_itabashi(self, levels, now_ms, utc_sec):
        """駐車場もガレージも DO2 と DO3。電気錠の CH1 は動かさない。"""
        events = []
        open_now = self.schedule_open(utc_sec)
        allowed = self._lights_allowed(open_now)
        for ch in (1, 2):
            active = bool((levels or {}).get(ch, False))
            changed = self.debouncer.update(ch, active, now_ms)
            if changed is None:
                continue
            self.inputs[ch] = bool(changed)
            outputs = []
            if changed and allowed and self.guard_mode != "off":
                until = int(now_ms) + int(self.duration_sec) * 1000
                for out in self.light_channels:
                    self.hold_until[int(out)] = until
                    self.styles[int(out)] = "steady"
                outputs = list(self.light_channels)
            if self.lock_channel in outputs:
                outputs = [n for n in outputs if n != self.lock_channel]
            events.append(self._event(ch, bool(changed), open_now, outputs))
        return events

    def _poll_beam(self, levels, now_ms, utc_sec):
        """遠近の立上り。点灯秒は DO1 と DO2 で同じ。フラッシュは別。"""
        events = []
        open_now = self.schedule_open(utc_sec)
        allowed = self._lights_allowed(open_now)
        for ch in (1, 2):
            active = bool((levels or {}).get(ch, False))
            changed = self.debouncer.update(ch, active, now_ms)
            if changed is None:
                continue
            self.inputs[ch] = bool(changed)
            outputs = []
            if changed and allowed and self.security_mode != "SILENT":
                self.beam.trigger(ch, now_ms)
                raw = self.beam.levels(now_ms)
                index = 0
                while index < len(raw):
                    if raw[index]:
                        outputs.append(index + 1)
                    index += 1
            events.append(self._event(ch, bool(changed), open_now, outputs))
        return events

    def pulse_lock(self, now_ms, ms=None):
        """電気錠はワンショット。50ms 未満は切り上げ、5 秒を超えたら切る。"""
        if self.lock_channel is None:
            return None
        duration = self.unlock_ms if ms is None else int(ms)
        if duration < 50:
            duration = 50
        if duration > LOCK_LIMIT_SEC * 1000:
            duration = LOCK_LIMIT_SEC * 1000
        ch = int(self.lock_channel)
        self.force_until[ch] = int(now_ms) + duration
        self.manual_latch[ch] = False
        self.hold_until[ch] = None
        return ch, duration

    def apply_manual(self, body, now_ms):
        """手動は昼夜を待たない。Keep Rising は秒数、他はラッチ。"""
        if self.family == "keeprising":
            channels = body.get("channels") if isinstance(body, dict) else []
            if not isinstance(channels, (list, tuple)):
                channels = []
            if truthy_flag(body.get("release")):
                self.release(channels)
                return
            style = body.get("style") if isinstance(body, dict) else None
            plan = []
            for ch in channels:
                try:
                    num = int(ch)
                except Exception:
                    continue
                if style is None:
                    plan.append((num, "steady"))
                else:
                    plan.append((num, normalize_mode(style)))
            self.arm(
                plan,
                now_ms,
                True,
                body.get("durationSec") if isinstance(body, dict) else None,
                style_any=style is not None,
            )
            return
        cmd = str((body or {}).get("command") or "")
        self._manual_command(cmd, now_ms, body or {})

    def _manual_command(self, cmd, now_ms, body):
        """スケジュールは見ない。通電上限だけは後段で掛ける。"""
        if cmd in ("light_all_off", "lights_off"):
            for ch in self.light_channels:
                self.manual_latch[int(ch)] = False
                self.hold_until[int(ch)] = None
                self.force_until[int(ch)] = None
            return
        if cmd in ("light_24v_off", "light_1_off"):
            self._latch_off(2 if self.family == "itabashi" else 1)
            return
        if cmd in ("light_100v_off", "light_2_off"):
            self._latch_off(3 if self.family == "itabashi" else 2)
            return
        if cmd in ("flash_off",):
            self._latch_off(3)
            return
        if cmd == "unlock" or cmd == "pulse_lock":
            self.pulse_lock(now_ms, body.get("durationMs"))
            return
        targets = []
        style = "steady"
        if cmd == "light_all_on":
            targets = list(self.light_channels)
        elif cmd in ("light_24v_on", "light_1_on"):
            targets = [2 if self.family == "itabashi" else 1]
        elif cmd in ("light_100v_on", "light_2_on"):
            targets = [3 if self.family == "itabashi" else 2]
        elif cmd in ("light_24v_strobe", "flash_on"):
            targets = [2 if cmd == "light_24v_strobe" else 3]
            if self.family == "beam" and cmd == "flash_on":
                targets = [3]
            style = "blink" if "strobe" in cmd or cmd == "flash_on" else "steady"
            if cmd == "flash_on" and self.family == "beam":
                style = "steady"
        if self.lock_channel is not None:
            targets = [ch for ch in targets if int(ch) != int(self.lock_channel)]
        for ch in targets:
            num = int(ch)
            self.manual_latch[num] = True
            self.styles[num] = style
            self.hold_until[num] = None

    def _latch_off(self, channel):
        num = int(channel)
        self.manual_latch[num] = False
        self.hold_until[num] = None
        self.force_until[num] = None

    def apply_day_test(self, di, now_ms, duration_sec=None):
        """時間外でも、その時点の連動計画を一度出す。"""
        if self.family != "keeprising":
            return []
        try:
            ch = int(di)
        except Exception:
            return []
        if ch not in (1, 2, 3, 4):
            return []
        return self.arm(
            self._respect_patlite(self.plan_for(ch, now_ms)),
            now_ms,
            True,
            duration_sec,
        )

    def apply_command(self, body, now_ms):
        """届いた設定と、手動と、日中テストを反映する。"""
        if not isinstance(body, dict):
            return False
        settings = body.get("settings")
        if isinstance(settings, dict):
            self.apply_rules(settings)
        elif any(
            key in body
            for key in (
                "siteProfile",
                "security_mode",
                "durationSec",
                "scheduleStart",
                "beamLinkMode",
            )
        ):
            self.apply_rules(body)
        cmd = str(body.get("command") or "").strip().lower()
        if self.family == "keeprising":
            if cmd == "manual":
                self.apply_manual(body, now_ms)
                return True
            if cmd != "day_test":
                return bool(settings) or bool(cmd == "")
            if body.get("di") is not None:
                self.apply_day_test(
                    body.get("di"), now_ms, body.get("durationSec")
                )
                return True
            channels = body.get("channels")
            if not isinstance(channels, (list, tuple)):
                channels = []
            self.arm(channels, now_ms, True, body.get("durationSec"))
            return True
        if cmd:
            self._manual_command(cmd, now_ms, body)
            return True
        return bool(settings)

    def _physical_keeprising(self, now_ms, utc_sec):
        open_now = self.schedule_open(utc_sec)
        allow_hold = self.outputs_allowed(open_now)
        levels = {}
        floods = self._flood_set()
        for ch in OUTPUT_CHANNELS:
            forced = self._still(self.force_until.get(ch), now_ms)
            held = self._still(self.hold_until.get(ch), now_ms)
            if held and not allow_hold and not forced:
                self.hold_until[ch] = None
                held = False
            if not forced:
                self.force_until[ch] = None
            logical = held or forced
            logical = self._cut_if_limited(ch, logical, now_ms)
            if not logical:
                levels[ch] = False
                continue
            if ch in floods and self.styles.get(ch) == "blink":
                phase = (int(now_ms) // int(self.blink_ms)) % 2
                levels[ch] = phase == 0
            elif self.styles.get(ch) == "blink":
                phase = (int(now_ms) // int(self.blink_ms)) % 2
                levels[ch] = phase == 0
            else:
                levels[ch] = True
        self.last_levels = levels
        return levels

    def _physical_gated(self, now_ms, utc_sec, desired):
        open_now = self.schedule_open(utc_sec)
        allowed = self._lights_allowed(open_now)
        levels = {}
        for ch in OUTPUT_CHANNELS:
            latched = bool(self.manual_latch.get(ch))
            forced = self._still(self.force_until.get(ch), now_ms)
            held = self._still(self.hold_until.get(ch), now_ms)
            sensor = bool(desired.get(ch, False))
            if self.family == "itabashi" and ch == self.lock_channel:
                sensor = False
                held = False
            if held and not allowed and not forced and not latched:
                self.hold_until[ch] = None
                held = False
            if sensor and not allowed and not forced and not latched:
                sensor = False
            logical = latched or forced or held or sensor
            logical = self._cut_if_limited(ch, logical, now_ms)
            if not logical:
                levels[ch] = False
                continue
            if self.styles.get(ch) == "blink":
                phase = (int(now_ms) // int(self.blink_ms or 250)) % 2
                levels[ch] = phase == 0
            else:
                levels[ch] = True
        self.last_levels = levels
        return levels

    def physical(self, now_ms, utc_sec):
        """コイルへ書く真偽。点滅相の前に、連続通電の上限を見る。"""
        if self.family == "keeprising":
            return self._physical_keeprising(now_ms, utc_sec)
        if self.family == "bench":
            return {ch: False for ch in OUTPUT_CHANNELS}
        desired = {}
        paused = False
        guard = getattr(self, "chatter", None)
        if guard is not None:
            try:
                paused = bool(guard.relays_paused())
            except Exception:
                paused = False
        if self.family == "beam" and self.security_mode != "SILENT" and not paused:
            raw = self.beam.levels(now_ms)
            desired[1] = bool(raw[0])
            desired[2] = bool(raw[1])
            desired[3] = bool(raw[2])
        return self._physical_gated(now_ms, utc_sec, desired)

    def next_wait_ms(self, now_ms):
        """待ちは 500ms 以下。点滅中はその位相の残りを返す。"""
        if self.family == "beam":
            return self.beam.next_wait_ms(now_ms)
        step = int(self.blink_ms or 200)
        if step < 1:
            step = 200
        if step > 500:
            step = 500
        return step

    def _watch_chatter(self, levels, now_ms):
        """デバウンスは変えない。捨てた揺れと張り付きだけを見る。"""
        guard = getattr(self, "chatter", None)
        if guard is None:
            return
        for ch, active in (levels or {}).items():
            try:
                guard.note_level(int(ch), now_ms, bool(active))
            except Exception:
                continue
        try:
            guard.drain_aborts(self.debouncer, now_ms)
        except Exception:
            pass

    def _silence_auto_outputs(self):
        """退避中はセンサー連動の保持だけ切る。手動と電気錠パルスは残す。"""
        guard = getattr(self, "chatter", None)
        if guard is None or not guard.relays_paused():
            return
        lock = self.lock_channel
        for ch in list(self.hold_until.keys()):
            if lock is not None and int(ch) == int(lock):
                continue
            self.hold_until[ch] = None

    def tick(self, levels, now_ms, utc_sec):
        """入力を確定してからコイル値を返す。通信はこの後。"""
        self._watch_chatter(levels, now_ms)
        self._silence_auto_outputs()
        self.poll_inputs(levels, now_ms, utc_sec)
        self._silence_auto_outputs()
        return self.physical(now_ms, utc_sec)


def load_site_config():
    """無い現場では None。例外で起動は止めない。"""
    try:
        import config
    except ImportError:
        return None
    return config


def engine_from_config(config=None):
    """config.py の SITE_PROFILE で現場を選ぶ。未設定は無出力。"""
    if config is None:
        config = load_site_config()
    name = "bench"
    if config is not None:
        picked = getattr(config, "SITE_PROFILE", None)
        if picked:
            name = str(picked)
    engine = CoreEngine(name)
    rules = coerce_rules(config)
    if rules:
        engine.apply_cloud(rules)
    return engine


def channel_roles(config=None):
    """config.py の CHANNEL_ROLE を優先する。無ければプロファイル。"""
    engine = engine_from_config(config) if config is not None else None
    if engine is not None:
        return engine.roles
    raw = None
    if config is not None:
        raw = getattr(config, "CHANNEL_ROLE", None)
    if not isinstance(raw, dict) or not raw:
        return _role_map({1: "light", 2: "light", 3: "alarm"})
    return _role_map(raw)


def fallback_static(config=None):
    """予備 IP。config.py があればそれを使う。"""
    if config is None:
        return (FALLBACK_IP, FALLBACK_MASK, FALLBACK_GATEWAY, FALLBACK_DNS)
    return (
        str(getattr(config, "STATIC_IP", FALLBACK_IP)),
        str(getattr(config, "STATIC_MASK", FALLBACK_MASK)),
        str(getattr(config, "STATIC_GATEWAY", FALLBACK_GATEWAY)),
        str(getattr(config, "STATIC_DNS", FALLBACK_DNS)),
    )


def _kick(wdt):
    if wdt is None:
        return
    try:
        wdt.feed()
    except Exception:
        pass


def _init_wdt():
    """基板の WDT。独自モジュールは使わない。タイムアウトは 8 秒。"""
    try:
        import machine
    except ImportError:
        return None
    try:
        return machine.WDT(timeout=WDT_TIMEOUT_MS)
    except Exception:
        return None


def _open_do_pins():
    from machine import Pin

    pins = {}
    for channel, gpio in DO_GPIO.items():
        pin = Pin(gpio, Pin.OUT)
        pin.value(0)
        pins[channel] = pin
    return pins


def _open_di_pins(config):
    from machine import Pin

    pull = None
    try:
        pull = Pin.PULL_UP
    except Exception:
        pull = None
    pins = {}
    mapping = DI_GPIO
    if config is not None and isinstance(getattr(config, "DI_GPIO", None), dict):
        mapping = config.DI_GPIO
    for channel, gpio in mapping.items():
        try:
            if pull is None:
                pins[int(channel)] = Pin(int(gpio), Pin.IN)
            else:
                pins[int(channel)] = Pin(int(gpio), Pin.IN, pull)
        except Exception:
            continue
    return pins


def _read_di(pins, active_low):
    levels = {}
    for channel, pin in pins.items():
        try:
            raw = pin.value()
        except Exception:
            raw = 1
        if active_low:
            levels[int(channel)] = raw == 0
        else:
            levels[int(channel)] = raw == 1
    return levels


def _paint(kind, config=None):
    """RGB は基板の neopixel だけ。独自ファイルは import しない。"""
    try:
        import neopixel
        from machine import Pin
    except ImportError:
        return
    gpio = 2
    if config is not None:
        try:
            gpio = int(getattr(config, "RGB_LED_PIN", 2))
        except Exception:
            gpio = 2
    color = (0, 40, 0) if kind == "ok" else (40, 0, 0)
    if kind == "boot":
        color = (0, 0, 40)
    try:
        pixel = neopixel.NeoPixel(Pin(gpio), 1)
        pixel[0] = color
        pixel.write()
    except Exception:
        return


def _flag_exists():
    try:
        handle = open(OTA_REBOOT_FLAG, "r")
    except Exception:
        return False
    try:
        handle.read()
    finally:
        handle.close()
    try:
        import os

        os.remove(OTA_REBOOT_FLAG)
    except Exception:
        pass
    return True


def _machine_cause():
    try:
        import machine
    except ImportError:
        return "UNKNOWN"
    try:
        cause = machine.reset_cause()
    except Exception:
        return "UNKNOWN"
    names = (
        ("WDT_RESET", "WDT"),
        ("PWRON_RESET", "PWRON"),
        ("SOFT_RESET", "SOFT"),
    )
    for attr, label in names:
        value = getattr(machine, attr, None)
        if value is not None and cause == value:
            return label
    return "UNKNOWN"


def _pulse_rst(kick, sleep_ms):
    """RST を Low にして戻す。待ちは 400ms で給餌する。"""
    from machine import Pin

    pin = Pin(W5500_RST, Pin.OUT)
    pin.value(0)
    sleep_slices(RECOVER_SLICE_MS, kick, sleep_ms, RECOVER_SLICE_MS)
    pin.value(1)
    sleep_slices(RECOVER_SLICE_MS, kick, sleep_ms, RECOVER_SLICE_MS)


def _open_nic(kick, sleep_ms):
    """W5500 を起こす。失敗してもリレーのループは続ける。"""
    try:
        import network
        from machine import Pin, SPI
    except ImportError:
        return None
    try:
        _pulse_rst(kick, sleep_ms)
    except Exception:
        pass
    try:
        if hasattr(network, "LAN"):
            return network.LAN()
    except Exception:
        pass
    try:
        if not hasattr(network, "WIZNET5K"):
            return None
        spi = SPI(
            W5500_SPI_ID,
            baudrate=2000000,
            polarity=0,
            phase=0,
            sck=Pin(W5500_SCK),
            mosi=Pin(W5500_MOSI),
            miso=Pin(W5500_MISO),
        )
        try:
            return network.WIZNET5K(
                spi, Pin(W5500_CS), Pin(W5500_RST), Pin(W5500_INT)
            )
        except TypeError:
            return network.WIZNET5K(spi, Pin(W5500_CS), Pin(W5500_RST))
    except Exception:
        return None


def _link_ready(nic):
    try:
        if nic is None or not nic.isconnected():
            return False
        ip = nic.ifconfig()[0]
    except Exception:
        return False
    return bool(ip) and ip != "0.0.0.0"


def _start_dhcp(nic):
    """PHY が下がっているときは DHCP を呼ばない。

    ifconfig('dhcp') は戻るまでウォッチドッグを給餌できない。
    ケーブルが無い卓上で呼ぶと、8秒で再起動する。
    """
    if nic is None:
        return
    try:
        if not nic.isconnected():
            return
    except Exception:
        return
    try:
        nic.ifconfig("dhcp")
    except TypeError:
        nic.ifconfig(("0.0.0.0", "255.255.255.0", "0.0.0.0", "8.8.8.8"))


def _apply_static_nic(nic, config):
    if nic is None:
        return
    nic.ifconfig(fallback_static(config))


def _bring_link(nic, kick, sleep_ms, config):
    """DHCP 10 秒のあと固定 IP。どちらも 400ms で給餌する。"""
    return recover_nic(
        nic,
        kick,
        sleep_ms,
        lambda: _pulse_rst(kick, sleep_ms),
        lambda: _start_dhcp(nic),
        lambda: _link_ready(nic),
        lambda: _apply_static_nic(nic, config),
    )


def api_host(config):
    """API_HOST が無ければ API_BASE のホストを使う。"""
    if config is not None:
        host = getattr(config, "API_HOST", None)
        if host:
            return str(host)
        base = str(getattr(config, "API_BASE", "") or "")
        if base:
            rest = base.split("://", 1)[-1]
            return rest.split("/", 1)[0].split(":")[0]
    return "tisly.jp"


def _resolve_ip(host):
    import socket

    info = socket.getaddrinfo(host, 443)
    return info[0][-1][0]


def service_once(engine, pins, levels, now_ms, utc_sec):
    """コイルを書いてから通信へ進む。ここがループの先。"""
    physical = engine.tick(levels, now_ms, utc_sec)
    for channel, on in physical.items():
        pin = pins.get(channel)
        if pin is None:
            continue
        try:
            pin.value(1 if on else 0)
        except Exception:
            continue
    return physical


def read_board_temperature_c():
    """内蔵温度。読めないときは None。心拍には null のまま載せる。"""
    try:
        import machine

        adc_cls = machine.ADC
        core = getattr(adc_cls, "CORE_TEMP", None)
        sensor = adc_cls(core) if core is not None else adc_cls(4)
        acc = 0
        index = 0
        while index < 4:
            acc += sensor.read_u16()
            index += 1
        reading = (acc / 4) * (3.3 / 65535)
        return celsius_from_reading(reading)
    except Exception:
        return None


def main():
    """実機の入口。ホストでは何もしない。通信の前に全 DO を切る。"""
    try:
        import machine
        from machine import Pin  # noqa: F401
    except ImportError:
        return
    wdt = _init_wdt()

    def kick():
        _kick(wdt)

    pins = _open_do_pins()
    force_outputs_off(lambda channel, level: pins[channel].value(level))
    boot_wait(kick, time.sleep_ms)
    try:
        import socket

        arm_ota_socket(socket, OTA_SOCKET_TIMEOUT_SEC)
    except Exception:
        pass
    config = load_site_config()
    _paint("boot", config)
    engine = engine_from_config(config)
    active_low = True
    if config is not None:
        active_low = bool(getattr(config, "DI_ACTIVE_LOW", True))
    try:
        di_pins = _open_di_pins(config)
    except Exception:
        di_pins = {}
    reason = reset_reason(_flag_exists(), _machine_cause())
    boot_ms = time.ticks_ms()
    try:
        engine.seed_inputs(_read_di(di_pins, active_low), boot_ms)
    except Exception:
        pass
    nic = _open_nic(kick, time.sleep_ms)
    _bring_link(nic, kick, time.sleep_ms, config)
    last_hb = None
    last_ntp = None
    link_fails = 0
    lan_was_up = False
    lan_down_ms = None
    pending_flap = None
    while True:
        kick()
        now = time.ticks_ms()
        if ntp_due(last_ntp, now):
            kick()
            try:
                import ntptime
                import socket

                arm_ota_socket(socket, 2)
                ntptime.timeout = 2
                # settime は UTC のまま。32400 は時計へ足さない。
                ntptime.settime()
                engine._ntp_ready = True
            except Exception:
                pass
            kick()
            last_ntp = now
        try:
            utc = int(time.time())
        except Exception:
            utc = None
        try:
            levels = _read_di(di_pins, active_low)
        except Exception:
            levels = {}
        service_once(engine, pins, levels, now, utc)
        link_up = _link_ready(nic)
        try:
            pending = engine.chatter.take_events()
        except Exception:
            pending = []
        if pending and link_up:
            if not _post_chatter(config, kick, engine, pending):
                try:
                    engine.chatter.restore_events(pending)
                except Exception:
                    pass
        elapsed = None
        if link_up and lan_down_ms is not None:
            try:
                elapsed = time.ticks_diff(now, lan_down_ms)
            except Exception:
                elapsed = None
        lan_was_up, lan_down_ms, flap_sec = observe_lan_link(
            lan_was_up, lan_down_ms, link_up, now, elapsed
        )
        if flap_sec is not None:
            pending_flap = flap_sec
        # 復帰の瞬間だけ即送る。失敗は次の5分に残す。
        scheduled = heartbeat_due(last_hb, now)
        due = scheduled or flap_sec is not None
        if due:
            temp = read_board_temperature_c()
            body = build_heartbeat(boot_ms, now, reason, temp)
            body["profile"] = engine.profile_name
            if pending_flap is not None:
                attach_lan_flap(body, pending_flap)
            reached = False
            # リンクが無いときに名前解決へ入ると、給餌が止まる。
            if link_up:
                try:
                    reached = _api_ok(config, kick)
                except Exception:
                    reached = False
            if scheduled or reached:
                last_hb = now
            link_fails, action = note_link_result(link_fails, reached)
            if reached:
                pending_flap = None
            if action == "reinit":
                nic = _open_nic(kick, time.sleep_ms)
                _bring_link(nic, kick, time.sleep_ms, config)
            elif action == "reset":
                try:
                    machine.reset()
                except Exception:
                    pass
            _paint("ok" if reached else "error", config)
        wait = engine.next_wait_ms(now)
        sleep_slices(wait, kick, time.sleep_ms, 200 if wait < 200 else None)


def _post_chatter(config, kick, engine, events):
    """退避イベントだけ送る。待ちは 3 秒。顧客向けの本文は作らない。"""
    kick()
    if config is None or not events:
        return False
    try:
        import urequests
        import json
    except Exception:
        return False
    site = str(getattr(config, "SITE_ID", "") or "")
    device = str(getattr(config, "DEVICE_ID", "") or "")
    base = str(getattr(config, "API_BASE", "https://tisly.jp") or "")
    base = base.rstrip("/")
    names = getattr(engine, "di_names", {}) or {}
    try:
        import socket
        socket.setdefaulttimeout(3)
    except Exception:
        pass
    ok = True
    for event in events:
        try:
            di = int(event.get("di") or 0)
        except Exception:
            di = 0
        sensor = names.get(di) or ("DI%d" % di)
        body = event_payload(site, device, sensor, event)
        res = None
        kick()
        try:
            raw = json.dumps(body)
            try:
                res = urequests.post(
                    base + PROTECT_PATH,
                    data=raw,
                    headers={"Content-Type": "application/json"},
                    timeout=3,
                )
            except TypeError:
                res = urequests.post(
                    base + PROTECT_PATH,
                    data=raw,
                    headers={"Content-Type": "application/json"},
                )
            code = int(getattr(res, "status_code", 0) or 0)
            if code < 200 or code >= 300:
                ok = False
        except Exception:
            ok = False
        finally:
            if res is not None:
                try:
                    res.close()
                except Exception:
                    pass
            kick()
    return ok


def _api_ok(config, kick):
    """疎通は 3 秒で切る。ソケットは必ず閉じる。"""
    kick()
    if config is None:
        return False
    host = api_host(config)
    port = int(getattr(config, "API_PORT", 443))
    sock = None
    try:
        import socket

        socket.setdefaulttimeout(3)
        now = 0
        try:
            now = time.ticks_ms()
        except Exception:
            now = 0
        ip = dns_lookup(host, now, _resolve_ip)
        sock = socket.socket()
        try:
            sock.settimeout(3)
        except Exception:
            pass
        kick()
        sock.connect((ip, port))
        kick()
        return True
    except Exception:
        try:
            dns_fail(host)
        except Exception:
            pass
        return False
    finally:
        def _close():
            if sock is not None:
                sock.close()

        close_and_collect(_close, gc.collect)


if __name__ == "__main__":
    main()
