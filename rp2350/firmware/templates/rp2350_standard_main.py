"""
新規現場の RP2350 は、このファイルを起点にする。
豊島邸 1.2.67、板橋自宅 1.6.12、
龍ヶ崎店の稼働スクリプトへは上書きしない。
config.py は物件固有のため、OTA でも触らない。
出荷時は firmware 直下へコピーし、
現場の main として使う。このパスのまま
起動しない。USB と PoE は同時に繋がない。
"""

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
# Waveshare W5500。別ファイルは import しない。
W5500_SPI_ID = 0
W5500_SCK = 34
W5500_MOSI = 35
W5500_MISO = 36
W5500_CS = 33
W5500_RST = 25
W5500_INT = 32
HEARTBEAT_PERIOD_MS = 300000
BLINK_MS = 500
LOCK_LIMIT_SEC = 5
ALARM_LIMIT_SEC = 180
LIGHT_LIMIT_SEC = 600
DO_COUNT = 8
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
# 未設定時の役割。電気錠は lock、
# 回転灯・ベル・フラッシュは alarm、
# 防犯ライトと投光器は light。
# 冷却ファンだけ fan。fan は切らない。
# 現場の割当は config.py の CHANNEL_ROLE。
DEFAULT_CHANNEL_ROLE = {
    1: "light",
    2: "light",
    3: "alarm",
    4: "alarm",
    5: "alarm",
    6: "alarm",
    7: "alarm",
    8: "alarm",
}
ROLE_LIMIT_SEC = {
    "lock": LOCK_LIMIT_SEC,
    "alarm": ALARM_LIMIT_SEC,
    "light": LIGHT_LIMIT_SEC,
    "fan": None,
}
# 予備 IP は config.py を正にする。
# ここは未設定のときの例。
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


def jst_clock(time_mod):
    """UTC に 9 時間を足して読む。
    基板の時計へは書き戻さない。
    """
    return time_mod.gmtime(time_mod.time() + JST_OFFSET_SEC)


def force_outputs_off(write_do):
    """通信より前に DO1〜DO8 を 0 にする。"""
    for channel in range(1, DO_COUNT + 1):
        write_do(channel, 0)


def arm_ota_socket(socket_mod, seconds=None):
    """待ちは 3 秒以下。
    8 秒の WDT には届かせない。
    """
    sec = OTA_SOCKET_TIMEOUT_SEC if seconds is None else int(seconds)
    if sec < 2:
        sec = 2
    if sec > 3:
        sec = 3
    socket_mod.setdefaulttimeout(sec)
    return sec


_DNS = {}


def sleep_slices(total_ms, kick, sleep_ms, slice_ms=None):
    """1 秒以上まとめない。
    400ms ごとに給餌する。
    """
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
    """TTL 6 時間。失敗 3 回で引き直す。
    結果はメモリだけ。Flash へは書かない。
    """
    row = _DNS.get(host)
    if row and int(row.get("fails", 0)) < DNS_FAIL_LIMIT:
        age = int(now_ms) - int(row.get("at", 0))
        if row.get("ip") and 0 <= age < DNS_TTL_MS:
            return row["ip"]
    ip = resolve(host)
    _DNS[host] = {"ip": ip, "at": int(now_ms), "fails": 0}
    return ip


def dns_fail(host):
    """連続 3 回でキャッシュを捨てる。"""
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
    """ソケットを閉じてから GC する。"""
    try:
        close()
    finally:
        collect()


def ntp_due(last_ms, now_ms):
    """起動時と 6 時間ごと。"""
    if last_ms is None:
        return True
    return int(now_ms) - int(last_ms) >= NTP_PERIOD_MS


def clear_dns():
    """テスト用。通常ループでは呼ばない。"""
    _DNS.clear()


def mark_ota_reboot(write_text):
    """置換の直前に旗を書く。
    次回の起動理由は OTA になる。
    """
    write_text(OTA_REBOOT_FLAG, "1")


def reset_reason(flag_exists, machine_cause):
    """旗があれば WDT より先に OTA。"""
    if flag_exists:
        return "OTA"
    cause = str(machine_cause or "").strip()
    if not cause:
        return "UNKNOWN"
    return cause


def version_query(site, version):
    """心拍の更新確認。force は付けない。"""
    return (
        "/api/firmware/{}/version?channel=production"
        "&firmware_version={}&ota_engine={}"
    ).format(site, version, OTA_ENGINE)


def boot_wait(kick, sleep_ms, total_ms=None, slice_ms=None):
    """起動後 2 秒を 500ms に割る。
    一括の sleep では WDT を止める。
    """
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
    """通信の連続失敗を数える。
    5 回でチップ再初期化。
    10 回でコールドリセット。
    成功したら数え直す。
    """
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
    """RST のあと active を切り直す。
    DHCP は 10 秒。400ms ごとに給餌。
    取れなければ固定 IP。
    """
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
    """DHCP を細切れに試し、
    失敗したら予備の固定 IP へ戻す。
    """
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
    """初回は 0 秒。以降は 5 分。"""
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
    """稼働秒、起動理由、盤内温度。"""
    diff = int(now_ms) - int(boot_ms)
    if diff < 0:
        diff = 0
    payload = {
        "uptime_sec": int(diff / 1000),
        "reset_reason": reason or "UNKNOWN",
        "board_temp": board_temp,
    }
    return payload


def celsius_from_reading(reading):
    """RP2350 内蔵温度の換算式。
    範囲外は送らない。
    """
    temp = round(27 - (float(reading) - 0.706) / 0.001721, 1)
    if temp < -40 or temp > 125:
        return None
    return temp


class OutputLimiter:
    """種類ごとの連続 ON 上限。
    ファンは None で切らない。
    """

    def __init__(self, roles=None):
        self.roles = dict(DEFAULT_CHANNEL_ROLE)
        if roles:
            for key, role in roles.items():
                self.roles[int(key)] = role
        self.since = {}
        self.held = set()

    def limit_ms(self, channel):
        role = self.roles.get(int(channel), "alarm")
        sec = ROLE_LIMIT_SEC.get(role, ALARM_LIMIT_SEC)
        if sec is None:
            return None
        return int(sec) * 1000

    def allow(self, channel, on, now_ms):
        """上限に達したら False。
        一度切ったあと、OFF まで再点灯しない。
        """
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
    """遠近の DO1・DO2 はスライダー秒。
    点滅の終わりは必ず 0。
    DO3 はフラッシュ秒だけで分ける。
    固定の 30 秒と固定回数は使わない。
    """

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
        """秒数を変えても開始時刻は残す。
        短い指定は、走っている窓を縮める。
        """
        self.mode = str(mode or "SILENT")
        self.light_ms = int(light_sec) * 1000
        self.flash_ms = int(flash_sec) * 1000
        self.flash_enabled = bool(flash_enabled)
        if self.mode == "SILENT":
            self.shape = "off"
            self.far_open = False
            self.flash_started = None

    def trigger(self, di, now_ms):
        """DI1 は遠、DI2 は近。"""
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
        """DO1, DO2, DO3。時間到達でライトは 0。"""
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
        """待ちは 500ms 以下。メインループへ戻す。"""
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
            waits.append(self.flash_ms - (int(now_ms) - int(self.flash_started)))
        step = min(waits)
        if step < 1:
            step = 1
        if step > 500:
            step = 500
        return int(step)


def load_site_config():
    """無い現場では None。例外で止めない。"""
    try:
        import config
    except ImportError:
        return None
    return config


def channel_roles(config=None):
    """config.py の CHANNEL_ROLE を優先する。"""
    raw = None
    if config is not None:
        raw = getattr(config, "CHANNEL_ROLE", None)
    if not isinstance(raw, dict) or not raw:
        return dict(DEFAULT_CHANNEL_ROLE)
    roles = dict(DEFAULT_CHANNEL_ROLE)
    for key, role in raw.items():
        roles[int(key)] = role
    return roles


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
    """基板の WDT。独自モジュールは使わない。"""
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


def _paint(kind):
    """RGB は基板の neopixel だけ。
    独自ファイルは import しない。
    """
    try:
        import neopixel
        from machine import Pin
    except ImportError:
        return
    color = (0, 40, 0) if kind == "ok" else (40, 0, 0)
    if kind == "boot":
        color = (0, 0, 40)
    try:
        pixel = neopixel.NeoPixel(Pin(2), 1)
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
    for name in ("WDT_RESET", "PWRON_RESET", "SOFT_RESET"):
        value = getattr(machine, name, None)
        if value is not None and cause == value:
            if name == "WDT_RESET":
                return "WDT"
            if name == "PWRON_RESET":
                return "PWRON"
            return "SOFT"
    return "UNKNOWN"


def _pulse_rst(kick, sleep_ms):
    """RST を Low にして戻す。
    待ちは 400ms で給餌する。
    """
    from machine import Pin

    pin = Pin(W5500_RST, Pin.OUT)
    pin.value(0)
    sleep_slices(RECOVER_SLICE_MS, kick, sleep_ms, RECOVER_SLICE_MS)
    pin.value(1)
    sleep_slices(RECOVER_SLICE_MS, kick, sleep_ms, RECOVER_SLICE_MS)


def _open_nic(kick, sleep_ms):
    """W5500 を起こす。失敗は None。"""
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
            return network.WIZNET5K(
                spi, Pin(W5500_CS), Pin(W5500_RST)
            )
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
    if nic is None:
        return
    try:
        nic.ifconfig("dhcp")
    except TypeError:
        nic.ifconfig(
            ("0.0.0.0", "255.255.255.0", "0.0.0.0", "8.8.8.8")
        )


def _apply_static_nic(nic, config):
    if nic is None:
        return
    nic.ifconfig(fallback_static(config))


def _bring_link(nic, kick, sleep_ms, config):
    """DHCP 10 秒のあと固定 IP。"""
    return recover_nic(
        nic,
        kick,
        sleep_ms,
        lambda: _pulse_rst(kick, sleep_ms),
        lambda: _start_dhcp(nic),
        lambda: _link_ready(nic),
        lambda: _apply_static_nic(nic, config),
    )


def api_ok(config, kick):
    """疎通は 3 秒で切る。
    ソケットは必ず閉じる。
    Flash へは書かない。
    """
    kick()
    if config is None:
        return False
    host = str(getattr(config, "API_HOST", "tisly.jp"))
    port = int(getattr(config, "API_PORT", 443))
    sock = None
    try:
        import socket

        socket.setdefaulttimeout(3)
        sock = socket.socket()
        try:
            sock.settimeout(3)
        except Exception:
            pass
        kick()
        sock.connect((host, port))
        kick()
        return True
    except Exception:
        return False
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass
        try:
            import gc

            gc.collect()
        except Exception:
            pass
        kick()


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

_TEMPLATE_CHATTER = None


def template_chatter_guard():
    """新規現場も同じ退避判定を使う。"""
    global _TEMPLATE_CHATTER
    if _TEMPLATE_CHATTER is None:
        _TEMPLATE_CHATTER = ChatterGuard()
    return _TEMPLATE_CHATTER


def read_template_di_levels():
    """未配線は空。新しい現場は DI の真偽をここに返す。デバウンスは 50ms のまま。"""
    return {}


def post_template_chatter(config, kick, guard):
    """退避の開始と復帰だけ送る。待ちは 3 秒。"""
    try:
        events = guard.take_events()
    except Exception:
        return
    if not events:
        return
    kick()
    try:
        import json
        import urequests
    except Exception:
        guard.restore_events(events)
        return
    site = str(getattr(config, "SITE_ID", "") or "")
    device = str(getattr(config, "DEVICE_ID", "") or "")
    base = str(getattr(config, "API_BASE", "https://tisly.jp") or "").rstrip("/")
    failed = []
    try:
        import socket
        socket.setdefaulttimeout(3)
    except Exception:
        pass
    for event in events:
        try:
            di = int(event.get("di") or 0)
        except Exception:
            di = 0
        body = event_payload(site, device, "DI%d" % di, event)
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
                failed.append(event)
        except Exception:
            failed.append(event)
        finally:
            if res is not None:
                try:
                    res.close()
                except Exception:
                    pass
            kick()
    if failed:
        guard.restore_events(failed)


def main():
    """実機の入口。ホストでは何もしない。
    通信の前に全 DO を切る。
    """
    try:
        import machine  # noqa: F401
        import time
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
    _paint("boot")
    config = load_site_config()
    # ネットワーク失敗でもリレー監視は続ける。
    nic = _open_nic(kick, time.sleep_ms)
    _bring_link(nic, kick, time.sleep_ms, config)
    reason = reset_reason(_flag_exists(), _machine_cause())
    boot_ms = time.ticks_ms()
    last_hb = None
    last_ntp = None
    link_fails = 0
    lan_was_up = False
    lan_down_ms = None
    pending_flap = None
    limiter = OutputLimiter(channel_roles(config))
    window = BeamWindow()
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
                ntptime.settime()
            except Exception:
                pass
            kick()
            last_ntp = now
        link_up = _link_ready(nic)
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
            temp = None
            body = build_heartbeat(boot_ms, now, reason, temp)
            body["ota_engine"] = OTA_ENGINE
            if pending_flap is not None:
                attach_lan_flap(body, pending_flap)
            reached = api_ok(config, kick)
            if scheduled or reached:
                last_hb = now
            if reached:
                pending_flap = None
            link_fails, action = note_link_result(link_fails, reached)
            if action == "reinit":
                nic = _open_nic(kick, time.sleep_ms)
                _bring_link(nic, kick, time.sleep_ms, config)
            elif action == "reset":
                try:
                    machine.reset()
                except Exception:
                    pass
            _paint("ok" if reached else "error")
        for channel in range(1, DO_COUNT + 1):
            if not limiter.allow(channel, pins[channel].value(), now):
                pins[channel].value(0)
        guard = template_chatter_guard()
        for ch, active in read_template_di_levels().items():
            try:
                guard.note_level(int(ch), now, bool(active))
            except Exception:
                pass
        paused = False
        try:
            paused = bool(guard.relays_paused())
        except Exception:
            paused = False
        if link_up:
            post_template_chatter(config, kick, guard)
        # 現場の DI はここで window.trigger(1 か 2, now)
        # を呼ぶ。秒数は configure のスライダー秒。
        # 退避中はセンサー連動のコイルを出さない。
        levels = window.levels(now)
        for index, level in enumerate(levels):
            channel = index + 1
            if paused:
                level = False
            allowed = limiter.allow(channel, bool(level), now)
            pins[channel].value(1 if allowed and not paused else 0)
        time.sleep_ms(window.next_wait_ms(now))


if __name__ == "__main__":
    main()
