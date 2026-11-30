"""
豊島邸 RP2350 ファームウェア — 実機 main.py 用

Waveshare RP2350-POE-ETH-8DI-8RO / MicroPython
母屋（主装置 8ch）・はなれ（子機 6ch）を BUILDING で切替。

機能:
- DI 100ms デバウンス + 遠近2段階ライト / フラッシュ
- クラウド同期 security_mode / light_schedule
- 5 分 heartbeat（board_temp / 過熱フラグ）
- 命令 long-poll waitMs + HB 同梱で即時リレー
- 物理 WDT 8 秒
- VPS /api/home/v1/toyoshima へイベント送信
"""

import json
import time

try:
    import uasyncio as asyncio
except ImportError:
    import asyncio

from machine import Pin


def _safe_print(*parts):
    """print 例外（端末エンコード等）で起動を落とさない。"""
    try:
        print(*parts)
    except Exception:
        try:
            text = " ".join([str(p) for p in parts])
            print(text.encode("ascii", "replace").decode("ascii"))
        except Exception:
            pass


# セーフモード（赤ランプ固定＝遠隔復旧不能を避ける）
SAFE_MODE = False
SAFE_MODE_REASON = ""


class _FallbackConfig:
    """config.py が壊れていても LAN と OTA だけは生かす最小設定。"""

    API_BASE = "https://tisly.jp"
    TENANT_ID = "TOYOSHIMA001"
    SITE_ID = "SEC-JP-TOYOSHIMA-001"
    HOME_SITE_ID = "HOME-JP-TOYOSHIMA"
    BUILDING = "main"
    REMOTE_TEST_TOKEN = "tisly2026test"
    DEVICE_ID = "rp2350-toyoshima-main-01"
    SECURITY_RULES_SITE_ID = "HOME-JP-TOYOSHIMA"
    SECURITY_RULES_SYNC_EVERY = 10
    POLL_INTERVAL_SEC = 3
    HEARTBEAT_INTERVAL_SEC = 300
    WDT_TIMEOUT_MS = 8000
    DHCP_TIMEOUT_SEC = 12
    RGB_LED_PIN = 2
    RGB_LED_COUNT = 1
    CH_GPIO = {1: 17, 2: 18, 3: 19, 4: 20, 5: 21, 6: 22, 7: 23, 8: 24}
    DI_GPIO = {1: 9, 2: 10, 3: 11, 4: 12, 5: 13, 6: 14, 7: 15, 8: 16}
    DI_ACTIVE_LOW = True
    DI_DEBOUNCE_MS = 100
    # 母屋 DI1/DI2 は B接点。LED点灯が待機。
    DI_CONTACT = {1: "NC", 2: "NC"}
    FIRMWARE_VERSION = "safe-mode"
    OTA_SITE = "toyoshima"
    OTA_VERSION = "0.0.0"
    OTA_CHANNEL = "production"


try:
    import config
except Exception as _config_exc:
    SAFE_MODE = True
    SAFE_MODE_REASON = "config: {}".format(_config_exc)
    _safe_print("[toyoshima] config.py load failed - fallback:", _config_exc)
    config = _FallbackConfig()

try:
    from toyoshima_security import (
        BOARD_TEMP_OVERHEAT_C,
        DI_DEBOUNCE_MS,
        FIRMWARE_LOGIC_VERSION,
        HEARTBEAT_INTERVAL_SEC,
        SITE_ID,
        TENANT_ID,
        ToyoshimaDetachedController,
        ToyoshimaMainHouseController,
        WDT_TIMEOUT_MS,
        build_heartbeat_payload,
        init_watchdog,
        kick_watchdog,
        bind_fan_output,
        read_board_temperature_c,
        tick_board_fan_control,
        send_heartbeat_with_retry,
        send_toyoshima_event,
        send_toyoshima_heartbeat,
        release_boot_latch,
        di_is_triggered,
    )
except Exception as _logic_exc:
    # 制御ロジックが壊れても OTA 待機だけは動かす。
    SAFE_MODE = True
    SAFE_MODE_REASON = "logic: {}".format(_logic_exc)
    _safe_print("[toyoshima] logic load failed - safe mode:", _logic_exc)

    BOARD_TEMP_OVERHEAT_C = 60.0
    DI_DEBOUNCE_MS = 100
    FIRMWARE_LOGIC_VERSION = "safe-mode"
    HEARTBEAT_INTERVAL_SEC = 300
    SITE_ID = "SEC-JP-TOYOSHIMA-001"
    TENANT_ID = "TOYOSHIMA001"
    WDT_TIMEOUT_MS = 8000
    ToyoshimaDetachedController = None
    ToyoshimaMainHouseController = None

    def build_heartbeat_payload(
        building, site_id=None, device_id=None, extra=None
    ):
        payload = {
            "building": building,
            "siteId": site_id or SITE_ID,
            "deviceId": device_id,
            "tenantId": TENANT_ID,
            "safe_mode": True,
        }
        if extra:
            payload.update(extra)
        return payload

    def init_watchdog(timeout_ms):
        try:
            from machine import WDT

            return WDT(timeout=int(timeout_ms))
        except Exception as exc:
            _safe_print("[toyoshima] WDT unavailable:", exc)
            return None

    def kick_watchdog(wdt):
        if wdt is None:
            return
        try:
            wdt.feed()
        except Exception:
            pass

    def read_board_temperature_c():
        return None

    def bind_fan_output(_set_ch):
        return None

    def tick_board_fan_control(_set_ch=None, available_chs=None):
        return False

    def send_heartbeat_with_retry(send_fn, kick_wdt=None):
        try:
            return bool(send_fn())
        except Exception:
            return False

    def send_toyoshima_event(*_args, **_kwargs):
        return False

    def send_toyoshima_heartbeat(*_args, **_kwargs):
        return False

    def release_boot_latch(states, active_fn):
        return []

    def di_is_triggered(raw_on, di, table=None):
        led = bool(raw_on)
        try:
            n = int(di)
        except Exception:
            n = 0
        kind = "NC" if n in (1, 2) else "NO"
        if isinstance(table, dict):
            raw = table.get(n, table.get(str(n)))
            if raw:
                text = str(raw).strip().upper()
                kind = "NC" if text in ("NC", "B") else "NO"
        if kind == "NC":
            return not led
        return led

try:
    import urequests
except Exception:
    urequests = None

# 付帯モジュールの破損で main 全体を落とさない（ImportError 以外も捕捉）
try:
    from tisly_ota import has_ota_update_from_body
    from tisly_ota import local_version as ota_local_version
    from tisly_ota import mark_boot_ok
    from tisly_ota import maybe_update as ota_maybe_update
except Exception:
    try:
        from lib.tisly_ota import has_ota_update_from_body
        from lib.tisly_ota import local_version as ota_local_version
        from lib.tisly_ota import mark_boot_ok
        from lib.tisly_ota import maybe_update as ota_maybe_update
    except Exception as _ota_exc:
        _safe_print("[toyoshima] tisly_ota load failed:", _ota_exc)
        has_ota_update_from_body = None
        ota_local_version = None
        mark_boot_ok = None
        ota_maybe_update = None

try:
    from tisly_self_test import get_runner as get_kitting_runner
except Exception as _kit_exc:
    _safe_print("[toyoshima] tisly_self_test load failed:", _kit_exc)
    get_kitting_runner = None

# --- W5500 SPI ピン（Waveshare 準拠） ---
W5500_SPI_ID = 0
W5500_SCK = 34
W5500_MOSI = 35
W5500_MISO = 36
W5500_CS = 33
W5500_RST = 25
W5500_INT = 32
# 連続失敗。5回でチップを入れ直す。
# 10回で基板を再起動する。
LINK_FAILS_REINIT = 5
LINK_FAILS_RESET = 10
DHCP_RECOVER_MS = 10000
RECOVER_SLICE_MS = 400


# --- Waveshare RP2350-POE-ETH-8DI-8RO 公式ピン配列 ---
# RO1〜RO8 = GPIO17〜24 / DI1〜DI8 = GPIO9〜16
# config.py は OTA skipFiles のため実機側が古いままになる。
# CH1/CH2 が欠落した config でも本テーブルで必ず生成する。
BOARD_CH_GPIO = {1: 17, 2: 18, 3: 19, 4: 20, 5: 21, 6: 22, 7: 23, 8: 24}
BOARD_DI_GPIO = {1: 9, 2: 10, 3: 11, 4: 12, 5: 13, 6: 14, 7: 15, 8: 16}


def _resolve_pin_map(attr_name, board_map, label):
    """公式配列を正とし、config 側のズレ・欠落を補正する。"""
    resolved = dict(board_map)
    cfg = getattr(config, attr_name, None)
    if isinstance(cfg, dict):
        for key, gpio in cfg.items():
            try:
                idx = int(key)
                gpio_no = int(gpio)
            except Exception:
                continue
            if idx in board_map and gpio_no != board_map[idx]:
                _safe_print(
                    "[toyoshima] {}{} GPIO{} -> official GPIO{}".format(
                        label, idx, gpio_no, board_map[idx]
                    )
                )
    return resolved


def _relay_gpio_level(channel, on):
    """論理ONをGPIOレベルへ変換する。
    豊島邸 Waveshare 8RO は HIGH=コイルON を強制する。
    skipFiles の config.py が RO_ACTIVE_LOW=True でも反転しない。
    """
    invert = False
    invert_map = getattr(config, "CH_INVERT", None)
    if invert_map:
        invert = bool(invert_map.get(channel, False))
    if invert:
        return 0 if on else 1
    return 1 if on else 0


def _sensor_near_allows_flash():
    """外周が先の段階侵入のときだけ DO3 を許可する。"""
    if _security is None:
        return False
    planner = getattr(_security, "plan_main_response", None)
    if not planner:
        return False
    try:
        plan = planner(2)
    except Exception:
        return False
    return bool(plan.get("do3"))


def _channels_for_manual_cmd(cmd):
    """PWA 命令名から駆動 CH を決める。"""
    cmd = str(cmd or "").strip().lower()
    if cmd in (
        "do1_on",
        "do1_off",
        "ch1_on",
        "ch1_off",
        "light1_on",
        "light1_off",
        "sensor_far",
        "di1_alarm",
    ):
        return [1]
    if cmd in (
        "do2_on",
        "do2_off",
        "ch2_on",
        "ch2_off",
        "light2_on",
        "light2_off",
    ):
        return [2]
    if cmd in (
        "do3_on",
        "do3_off",
        "ch3_on",
        "ch3_off",
        "flash_on",
        "flash_off",
        "flash_test",
        "patlite_test",
    ):
        return [2] if _building() == "detached" else [3]
    if cmd in (
        "bulk_on",
        "bulk_off",
        "light_all_on",
        "light_all_off",
    ):
        return [1] if _building() == "detached" else [1, 2, 3]
    if cmd in ("sensor_near", "di2_alarm"):
        # 至近の既定はライトのみ。DO3 は段階侵入の plan が足す
        return [1] if _building() == "detached" else [1, 2]
    return []


CH_GPIO_MAP = _resolve_pin_map("CH_GPIO", BOARD_CH_GPIO, "CH")
DI_GPIO_MAP = _resolve_pin_map("DI_GPIO", BOARD_DI_GPIO, "DI")

_di_active_low = bool(getattr(config, "DI_ACTIVE_LOW", True))
# 未結線の DI は「非検知」側へ固定する。
# アクティブLow（接点ON=GPIO LOW）なので内部プルアップ。
# プルダウンにすると未結線が LOW になり、遠/近の誤発報になる。
_di_pull = Pin.PULL_UP if _di_active_low else Pin.PULL_DOWN


def _init_relay_pins():
    """1本の GPIO 失敗で全停止しないよう CH 単位で保護する。"""
    pins = {}
    for ch in sorted(CH_GPIO_MAP.keys()):
        gpio = CH_GPIO_MAP[ch]
        try:
            pin = Pin(gpio, Pin.OUT)
            pin.value(_relay_gpio_level(ch, False))
            pins[ch] = pin
        except Exception as exc:
            _safe_print(
                "[toyoshima] CH{} GPIO{} init failed: {}".format(
                    ch, gpio, exc
                )
            )
    return pins


def _make_di_pin(gpio):
    """DI を入力にし、内部プルを明示して未結線のフローティングを止める。"""
    pin = Pin(gpio, Pin.IN, _di_pull)
    try:
        pin.init(Pin.IN, _di_pull)
    except Exception:
        pass
    return pin


def _init_di_pins():
    """DI も 1 本ずつ保護して初期化する。DI1/DI2 は同じプル。"""
    pins = {}
    for di in sorted(DI_GPIO_MAP.keys()):
        gpio = DI_GPIO_MAP[di]
        try:
            pins[di] = _make_di_pin(gpio)
        except Exception as exc:
            _safe_print(
                "[toyoshima] DI{} GPIO{} init failed: {}".format(
                    di, gpio, exc
                )
            )
    return pins


try:
    CH_PINS = _init_relay_pins()
except Exception as _ch_exc:
    SAFE_MODE = True
    SAFE_MODE_REASON = "relay init: {}".format(_ch_exc)
    _safe_print("[toyoshima] relay init failed - safe mode:", _ch_exc)
    CH_PINS = {}

try:
    DI_PINS = _init_di_pins()
except Exception as _di_exc:
    SAFE_MODE = True
    SAFE_MODE_REASON = "di init: {}".format(_di_exc)
    _safe_print("[toyoshima] DI init failed - safe mode:", _di_exc)
    DI_PINS = {}

ch_states = {str(i): "off" for i in range(1, 9)}
input_states = {str(i): "off" for i in range(1, 9)}

_lan = None
# リンク断の開始。メモリだけ。Flashへは書かない。
_lan_was_up = False
_lan_down_ms = None
_pending_lan_flap_sec = None
_link_fails = 0
_security = None
_wdt = None
_netguard = False
_last_ntp_ms = None
_dns_wrapped = False
_dns_lookup = None
_rgb = None
_rgb_blink_on = False
_boot_ms = time.ticks_ms()
_last_hb_ok = False
_kit = None
_pending_hb_cmd = None
_pending_events = []
# DI サンプリングを HTTP 長待ちで潰さない。
# 命令は 0ms GET + 50ms idle で即時取得する。
COMMAND_WAIT_MS = 0
LOOP_IDLE_MS = 50
EVENT_RETRY_MS = 200


def log(msg):
    _safe_print("[豊島邸]", msg)


def log_error(msg):
    _safe_print("[豊島邸] error:", msg)


def _building():
    return str(getattr(config, "BUILDING", "main")).strip() or "main"


def _site_id():
    return str(getattr(config, "SITE_ID", SITE_ID))


def _device_id():
    return str(getattr(config, "DEVICE_ID", "rp2350-toyoshima-main-01"))


def _uptime_sec():
    return int(time.ticks_diff(time.ticks_ms(), _boot_ms) / 1000)


def _load_do_guard():
    """通電ガード。モジュールが無くても起動する。"""
    try:
        import tisly_do_guard as mod
        return mod
    except ImportError:
        try:
            from lib import tisly_do_guard as mod
            return mod
        except ImportError:
            return None


_do_mod = _load_do_guard()
_do_guard = _do_mod.DoGuard("toyoshima") if _do_mod else None
_reset_reason = "UNKNOWN"
_cutting = False
if _do_mod:
    try:
        _reset_reason = _do_mod.read_reset_reason()
    except Exception:
        _reset_reason = "UNKNOWN"


def _boot_do_off():
    """ネットワークより前に全DOを切る。"""
    if _do_mod:
        try:
            _do_mod.boot_all_do_off(
                CH_GPIO_MAP,
                off_level=lambda ch: _relay_gpio_level(ch, False),
            )
        except Exception:
            pass
    for ch in sorted(CH_PINS.keys()):
        try:
            CH_PINS[ch].value(_relay_gpio_level(ch, False))
            ch_states[str(ch)] = "off"
            _note_do(ch, False)
        except Exception:
            pass


def _note_do(channel, on):
    if not _do_guard:
        return
    try:
        _do_guard.note(channel, bool(on), time.ticks_ms())
    except Exception:
        pass


def _enforce_do_limits():
    """上限を超えたDOを切る。遮断中は再入しない。"""
    global _cutting
    if _cutting or not _do_guard:
        return
    _cutting = True
    try:
        now = time.ticks_ms()
        for ch in _do_guard.overdue(now):
            set_ch_output(ch, False)
            row = _do_guard.mark_cut(ch, now)
            limit = row.get("limit_sec") if row else "?"
            log("DO{} を {}秒で遮断".format(ch, limit))
    except Exception as exc:
        log_error("do limit: {}".format(exc))
    finally:
        _cutting = False


def _clear_health_cuts():
    if not _do_guard:
        return
    try:
        _do_guard.clear_pending()
    except Exception:
        pass


def init_rgb_led():
    """出荷判定 RGB と自己診断ランナーを起動。"""
    global _rgb, _kit
    if get_kitting_runner:
        try:
            _kit = get_kitting_runner(
                config=config,
                http_get=http_get,
                kick_wdt=lambda: kick_watchdog(_wdt),
            )
            _kit.run_config()
            log("kitting RGB status={}".format(_kit.status))
            return
        except Exception as e:
            _kit = None
            log_error("kitting init: {}".format(e))
    pin_no = int(getattr(config, "RGB_LED_PIN", 2))
    count = int(getattr(config, "RGB_LED_COUNT", 1))
    try:
        import neopixel

        _rgb = neopixel.NeoPixel(Pin(pin_no), count)
        set_rgb(48, 0, 0)
        log("RGB LED GPIO{} 初期化".format(pin_no))
    except Exception as e:
        _rgb = None
        log_error("RGB LED: {}".format(e))


def set_rgb(r, g, b):
    """RGB を即時反映（失敗は無視）。"""
    if _rgb is None:
        return
    try:
        _rgb[0] = (int(r), int(g), int(b))
        _rgb.write()
    except Exception:
        pass


def set_rgb_status(kind):
    """
    互換ラッパ。出荷判定ランナーがあれば
    そちらを優先し、無いときだけ直制御。
    """
    global _rgb_blink_on
    if _kit and kind != "safe":
        if kind == "error":
            _kit.note_heartbeat(False)
        elif kind == "ok":
            _kit.tick()
        else:
            _kit.apply_rgb()
        return
    if kind == "boot":
        _rgb_blink_on = not _rgb_blink_on
        if _rgb_blink_on:
            set_rgb(0, 0, 48)
        else:
            set_rgb(0, 0, 0)
    elif kind == "ok":
        _rgb_blink_on = not _rgb_blink_on
        if _rgb_blink_on:
            set_rgb(0, 48, 0)
        else:
            set_rgb(0, 0, 0)
    elif kind == "safe":
        # 橙点滅 = セーフモードで OTA 待機中（赤固定と区別する）
        _rgb_blink_on = not _rgb_blink_on
        if _rgb_blink_on:
            set_rgb(48, 24, 0)
        else:
            set_rgb(0, 0, 0)
    elif kind == "error":
        set_rgb(48, 0, 0)
    else:
        set_rgb(0, 0, 48)


def _wait_lan(lan, timeout_sec=15):
    """DHCP 待ち中も WDT をキック。"""
    deadline = time.ticks_add(time.ticks_ms(), int(timeout_sec * 1000))
    while time.ticks_diff(deadline, time.ticks_ms()) > 0:
        kick_watchdog(_wdt)
        if lan.isconnected():
            return True
        time.sleep_ms(200)
    return lan.isconnected()


def _apply_static_ip(nic):
    """DHCP 失敗時の固定 IP フォールバック。"""
    ip = str(getattr(config, "STATIC_IP", "192.168.1.235"))
    mask = str(getattr(config, "STATIC_MASK", "255.255.255.0"))
    gw = str(getattr(config, "STATIC_GATEWAY", "192.168.1.1"))
    dns = str(getattr(config, "STATIC_DNS", "8.8.8.8"))
    try:
        nic.ifconfig((ip, mask, gw, dns))
        log("固定IP適用: {} gw={}".format(ip, gw))
        time.sleep_ms(500)
        kick_watchdog(_wdt)
        return nic.ifconfig()
    except Exception as e:
        log_error("固定IP失敗: {}".format(e))
        return None


def _arm_feed_timer():
    """ドライバが固まる間だけ給餌する。
    呼び出しが戻ったら必ず止める。
    HTTP の待ちには使わない。
    """
    try:
        from machine import Timer
    except Exception:
        return None

    def _cb(_timer):
        kick_watchdog(_wdt)

    try:
        timer = Timer(-1)
    except Exception:
        try:
            timer = Timer()
        except Exception:
            return None
    try:
        timer.init(period=400, mode=Timer.PERIODIC, callback=_cb)
        return timer
    except Exception:
        return None


def _stop_feed_timer(timer):
    if timer is None:
        return
    try:
        timer.deinit()
    except Exception:
        pass


def _sleep_slices(total_ms, kick, sleep_ms):
    """1秒以上はまとめない。
    400msごとに給餌する。
    """
    left = int(total_ms)
    step = RECOVER_SLICE_MS
    if step < 200:
        step = 200
    if step > 500:
        step = 500
    while left > 0:
        try:
            kick()
        except Exception:
            pass
        chunk = step if left > step else left
        sleep_ms(chunk)
        left -= chunk
    try:
        kick()
    except Exception:
        pass


def _note_link_result(fails, ok):
    """通信の連続失敗を数える。
    5回でチップを入れ直す。
    10回で基板を再起動する。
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


def _recover_nic(
    nic, kick, sleep_ms, pulse_rst, start_dhcp, dhcp_ready, apply_static
):
    """RSTのあとactiveを切り直す。
    DHCPは10秒。400msごとに給餌。
    取れなければ固定IP。
    """
    pulse_rst()
    if nic is not None:
        try:
            nic.active(False)
        except Exception:
            pass
    kick()
    _sleep_slices(RECOVER_SLICE_MS, kick, sleep_ms)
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


def _pulse_w5500_rst(kick, sleep_ms):
    """RSTをLowにして戻す。
    待ちは400msで給餌する。
    """
    pin = Pin(W5500_RST, Pin.OUT)
    pin.value(0)
    _sleep_slices(RECOVER_SLICE_MS, kick, sleep_ms)
    pin.value(1)
    _sleep_slices(RECOVER_SLICE_MS, kick, sleep_ms)


def _link_ready(nic):
    try:
        if nic is None or not nic.isconnected():
            return False
        ip = nic.ifconfig()[0]
    except Exception:
        return False
    return bool(ip) and ip != "0.0.0.0"


def _start_nic_dhcp(nic):
    if nic is None:
        return
    try:
        nic.ifconfig("dhcp")
    except TypeError:
        nic.ifconfig(
            ("0.0.0.0", "255.255.255.0", "0.0.0.0", "8.8.8.8")
        )


def _apply_nic_static(nic):
    if nic is None:
        raise OSError("no-nic")
    cfg = _apply_static_ip(nic)
    if not cfg:
        raise OSError("static")


def _open_w5500():
    """W5500を起こす。失敗はNone。"""
    try:
        import network
        from machine import SPI, Pin as MPin
    except ImportError:
        return None
    try:
        if hasattr(network, "LAN"):
            timer = _arm_feed_timer()
            try:
                _kick()
                return network.LAN()
            finally:
                _stop_feed_timer(timer)
    except Exception:
        pass
    try:
        if not hasattr(network, "WIZNET5K"):
            return None
        spi = SPI(
            W5500_SPI_ID,
            baudrate=2000000,
            sck=MPin(W5500_SCK),
            mosi=MPin(W5500_MOSI),
            miso=MPin(W5500_MISO),
        )
        try:
            return network.WIZNET5K(
                spi,
                MPin(W5500_CS),
                MPin(W5500_RST),
                MPin(W5500_INT),
            )
        except TypeError:
            return network.WIZNET5K(
                spi, MPin(W5500_CS), MPin(W5500_RST)
            )
    except Exception as exc:
        log_error("W5500 open: {}".format(exc))
        return None


def _bring_nic(nic):
    """RSTのあとDHCPを10秒待つ。
    400msごとに給餌する。
    取れなければ固定IP。
    """
    global _lan
    kick = _kick

    def sleep_ms(ms):
        sleeper = getattr(time, "sleep_ms", None)
        if sleeper is not None:
            sleeper(int(ms))
            return
        time.sleep(int(ms) / 1000.0)

    if nic is None:
        nic = _open_w5500()

    def pulse():
        try:
            _pulse_w5500_rst(kick, sleep_ms)
        except Exception as exc:
            log_error("RST: {}".format(exc))

    def start():
        timer = _arm_feed_timer()
        try:
            _start_nic_dhcp(nic)
        finally:
            _stop_feed_timer(timer)

    kind = _recover_nic(
        nic,
        kick,
        sleep_ms,
        pulse,
        start,
        lambda: _link_ready(nic),
        lambda: _apply_nic_static(nic),
    )
    log("W5500復旧 {}".format(kind))
    if nic is None or kind == "down":
        return None
    try:
        cfg = nic.ifconfig()
    except Exception:
        return None
    ip = ""
    try:
        ip = cfg[0]
    except Exception:
        ip = ""
    if ip and ip != "0.0.0.0":
        _lan = nic
        return cfg
    return None


def init_ethernet(hard_reset=False):
    """DHCP → 失敗時固定IP の二重初期化。
    起動時だけW5500を入れ直す。
    """
    global _lan
    set_rgb_status("boot")
    log("Ethernet init（DHCP優先）")
    dhcp_sec = int(getattr(config, "DHCP_TIMEOUT_SEC", 6))
    if dhcp_sec > 6:
        dhcp_sec = 6
    kick_watchdog(_wdt)

    try:
        import network

        if hasattr(network, "LAN"):
            timer = _arm_feed_timer()
            try:
                kick_watchdog(_wdt)
                lan = network.LAN()
                kick_watchdog(_wdt)
                if not lan.isconnected():
                    try:
                        lan.active(True)
                    except Exception:
                        pass
                    kick_watchdog(_wdt)
            finally:
                _stop_feed_timer(timer)
            if not lan.isconnected():
                _wait_lan(lan, dhcp_sec)
            if not lan.isconnected():
                _apply_static_ip(lan)
                _wait_lan(lan, 5)
            if lan.isconnected():
                _lan = lan
                return lan.ifconfig()
    except Exception as e:
        log_error("network.LAN: {}".format(e))

    try:
        import network
        from machine import SPI, Pin as MPin

        timer = _arm_feed_timer()
        try:
            kick_watchdog(_wdt)
            spi = SPI(
                W5500_SPI_ID,
                baudrate=2_000_000,
                sck=MPin(W5500_SCK),
                mosi=MPin(W5500_MOSI),
                miso=MPin(W5500_MISO),
            )
            nic = network.WIZNET5K(
                spi, MPin(W5500_CS), MPin(W5500_RST)
            )
            kick_watchdog(_wdt)
            nic.active(True)
            kick_watchdog(_wdt)
            try:
                nic.ifconfig("dhcp")
            except TypeError:
                nic.ifconfig(
                    ["0.0.0.0", "255.255.255.0", "0.0.0.0", "8.8.8.8"]
                )
            kick_watchdog(_wdt)
        finally:
            _stop_feed_timer(timer)
        _wait_lan(nic, dhcp_sec)
        if not nic.isconnected():
            _apply_static_ip(nic)
            _wait_lan(nic, 5)
        if nic.isconnected():
            _lan = nic
            return nic.ifconfig()
    except Exception as e:
        log_error("network.WIZNET5K: {}".format(e))

    try:
        from ethernet_init import ethernet_init

        ifconfig = ethernet_init(
            static=(
                str(getattr(config, "STATIC_IP", "192.168.1.235")),
                str(getattr(config, "STATIC_MASK", "255.255.255.0")),
                str(getattr(config, "STATIC_GATEWAY", "192.168.1.1")),
                str(getattr(config, "STATIC_DNS", "8.8.8.8")),
            ),
            kick=lambda: kick_watchdog(_wdt),
            timeout_sec=6,
            wait_for_ip=True,
        )
        if ifconfig and ifconfig[0] and ifconfig[0] != "0.0.0.0":
            return ifconfig
    except ImportError:
        pass
    except Exception as e:
        log_error("ethernet_init: {}".format(e))
    if hard_reset:
        log("W5500ハードリセット")
        try:
            recovered = _bring_nic(_lan)
            if recovered:
                return recovered
        except Exception as e:
            log_error("W5500復旧: {}".format(e))
    return None


_NG_TTL_MS = 6 * 60 * 60 * 1000
_NG_FAILS = 3
_NG_SLICE_MS = 400
_NG_NTP_MS = 6 * 60 * 60 * 1000
_ng_dns = {}


def _ng_now_ms():
    """基板は ticks、ホストは秒。"""
    ticks = getattr(time, "ticks_ms", None)
    if ticks is not None:
        try:
            return int(ticks())
        except Exception:
            pass
    return int(time.time() * 1000)


def _ng_feed(kick):
    if kick is None:
        return
    try:
        kick()
    except Exception:
        pass


def _ng_sleep_fed(total_ms, kick=None, sleep_ms=None):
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
        _ng_feed(kick)
        step = _NG_SLICE_MS if left > _NG_SLICE_MS else left
        if step > 500:
            step = 500
        if step < 1:
            step = 1
        if sleeper is not None:
            sleeper(int(step))
        else:
            time.sleep(step / 1000.0)
        left -= step
    _ng_feed(kick)


def _ng_ntp_due(last_ms, now=None):
    """起動時と 6 時間ごと。"""
    if last_ms is None:
        return True
    current = _ng_now_ms() if now is None else int(now)
    return current - int(last_ms) >= _NG_NTP_MS


def _ng_cached_ip(host, now=None):
    """TTL 内かつ失敗 3 回未満。"""
    row = _ng_dns.get(host)
    if not row:
        return None
    ip = row.get("ip")
    if not ip:
        return None
    if int(row.get("fails", 0)) >= _NG_FAILS:
        return None
    current = _ng_now_ms() if now is None else int(now)
    age = current - int(row.get("at", 0))
    if age < 0 or age >= _NG_TTL_MS:
        return None
    return ip


def _ng_remember(host, ip, now=None):
    """解決結果はメモリだけ。"""
    current = _ng_now_ms() if now is None else int(now)
    _ng_dns[host] = {"ip": ip, "at": current, "fails": 0}


def _ng_note_ok(host):
    row = _ng_dns.get(host)
    if row is None:
        return
    row["fails"] = 0


def _ng_note_fail(host):
    """連続 3 回でキャッシュを捨てる。"""
    row = _ng_dns.get(host)
    if row is None:
        _ng_dns[host] = {"ip": None, "at": 0, "fails": 1}
        return 1
    fails = int(row.get("fails", 0)) + 1
    row["fails"] = fails
    if fails >= _NG_FAILS:
        _ng_dns.pop(host, None)
    return fails


def _ng_arm_timeout(socket_mod, sock=None, seconds=None):
    """待ちは 2〜3 秒。"""
    sec = 3 if seconds is None else seconds
    try:
        sec = float(sec)
    except Exception:
        sec = 3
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


def _ng_collect():
    try:
        import gc

        gc.collect()
    except Exception:
        pass


class _InlineNetGuard(object):
    """外部ファイルを import しない。"""

    now_ms = staticmethod(_ng_now_ms)
    ntp_due = staticmethod(_ng_ntp_due)
    cached_ip = staticmethod(_ng_cached_ip)
    remember = staticmethod(_ng_remember)
    note_ok = staticmethod(_ng_note_ok)
    note_fail = staticmethod(_ng_note_fail)
    arm_timeout = staticmethod(_ng_arm_timeout)
    collect = staticmethod(_ng_collect)
    sleep_fed = staticmethod(_ng_sleep_fed)


def _load_netguard():
    """通信ガードは main に内包する。"""
    global _netguard
    if _netguard is False or _netguard is None:
        _netguard = _InlineNetGuard()
    return _netguard


def _kick():
    try:
        kick_watchdog(_wdt)
    except Exception:
        pass


def _install_dns_cache():
    """接続先はメモリに残す。
    Flash へは書かない。
    失敗 3 回で捨てて引き直す。
    """
    global _dns_wrapped, _dns_lookup
    if _dns_wrapped:
        return
    guard = _load_netguard()
    if guard is None:
        return
    try:
        import socket
    except Exception:
        return
    raw = getattr(socket, "getaddrinfo", None)
    if not callable(raw):
        _dns_wrapped = True
        return

    def wrapped(host, port, *args):
        _kick()
        try:
            socket.setdefaulttimeout(EVENT_HTTP_TIMEOUT_SEC)
        except Exception:
            pass
        name = str(host)
        cached = None
        try:
            cached = guard.cached_ip(name)
        except Exception:
            cached = None
        if cached:
            _kick()
            return [(2, 1, 0, "", (cached, port))]
        _kick()
        try:
            infos = raw(host, port, *args)
        except Exception:
            try:
                socket._tisly_dns_failed = True
            except Exception:
                pass
            try:
                guard.note_fail(name)
            except Exception:
                pass
            raise
        _kick()
        try:
            sockaddr = infos[0][-1]
            ip = sockaddr[0] if isinstance(sockaddr, tuple) else sockaddr
            guard.remember(name, ip)
        except Exception:
            pass
        return infos

    _dns_lookup = wrapped
    try:
        socket.getaddrinfo = wrapped
    except Exception:
        # 組込 socket は属性の差し替えを拒否する。
        # 自前の通信は _resolve_host を使う。
        pass
    _dns_wrapped = True


def _resolve_host(host, port, *args):
    """キャッシュ付き解決。差し替えできない socket でも使う。"""
    if _dns_lookup is not None:
        return _dns_lookup(host, port, *args)
    import socket

    return socket.getaddrinfo(host, port, *args)


def _maybe_sync_ntp(force=False):
    """NTP は起動時と 6 時間ごと。
    失敗しても次の周期まで今の時計。
    """
    global _last_ntp_ms
    if _security is None or not get_ip():
        return
    guard = _load_netguard()
    now = guard.now_ms() if guard is not None else 0
    if (
        not force
        and guard is not None
        and not guard.ntp_due(_last_ntp_ms, now)
    ):
        return
    _kick()
    try:
        _security.sync_ntp_clock(kick=_kick)
    except Exception as exc:
        log_error("ntp: {}".format(exc))
    _kick()
    if guard is not None:
        _last_ntp_ms = guard.now_ms()
    else:
        _last_ntp_ms = 1


def get_ip():
    if _lan is not None:
        try:
            if _lan.isconnected():
                cfg = _lan.ifconfig()
                if cfg and cfg[0] and cfg[0] != "0.0.0.0":
                    return cfg[0]
        except Exception:
            pass
    sock = None
    try:
        import socket

        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.settimeout(2)
        except Exception:
            pass
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        if ip and ip != "0.0.0.0":
            return ip
    except Exception as e:
        log_error("IP detect: {}".format(e))
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass
    return None


def _http_headers(content_type=None):
    headers = {
        "X-Remote-Test-Token": getattr(
            config, "REMOTE_TEST_TOKEN", ""
        )
    }
    if content_type:
        headers["Content-Type"] = content_type
    return headers


# 通信は 3 秒で切る。WDT の 8 秒より前に戻る。
EVENT_HTTP_TIMEOUT_SEC = 3


def _split_api_base(url):
    """https://host[:port] を分解する。"""
    raw = str(url or "").strip()
    use_ssl = raw.startswith("https://")
    rest = raw.split("://", 1)[-1] if "://" in raw else raw
    hostport = rest.split("/", 1)[0]
    if ":" in hostport:
        host, port_s = hostport.rsplit(":", 1)
        try:
            port = int(port_s)
        except Exception:
            port = 443 if use_ssl else 80
    else:
        host = hostport
        port = 443 if use_ssl else 80
    return host, port, use_ssl


def _read_http_status(header_bytes):
    """HTTP/1.x 200 のステータスだけ読む。"""
    try:
        line = header_bytes.split(b"\r\n", 1)[0]
        parts = line.split()
        if len(parts) >= 2:
            return int(parts[1])
    except Exception:
        return 0
    return 0


def _decode_http(raw):
    """本文を文字列にする。失敗は空。"""
    if raw is None:
        return ""
    if isinstance(raw, str):
        return raw
    try:
        return raw.decode("utf-8")
    except Exception:
        try:
            return raw.decode("latin-1")
        except Exception:
            return ""


def _http_raw(method, path, body_bytes, timeout_sec):
    """GET と POST。待ちは 3 秒。
    成否にかかわらずソケットを閉じ、
    そのあと GC する。
    """
    _kick()
    _install_dns_cache()
    guard = _load_netguard()
    try:
        import socket
    except Exception as exc:
        log_error("socket import: {}".format(exc))
        return None, 0
    host, port, use_ssl = _split_api_base(
        getattr(config, "API_BASE", "https://tisly.jp")
    )
    if guard is not None:
        timeout_sec = guard.arm_timeout(socket, seconds=timeout_sec)
    else:
        if timeout_sec is None or timeout_sec > 3:
            timeout_sec = 3
        try:
            socket.setdefaulttimeout(timeout_sec)
        except Exception:
            pass
    token = getattr(config, "REMOTE_TEST_TOKEN", "")
    sock = None
    ok = False
    dns_failed = False
    try:
        _kick()
        try:
            infos = _resolve_host(
                host, port, 0, socket.SOCK_STREAM
            )
        except Exception:
            dns_failed = True
            raise
        addr = infos[0][-1]
        sock = socket.socket()
        try:
            sock.settimeout(timeout_sec)
        except Exception:
            pass
        _kick()
        sock.connect(addr)
        _kick()
        if use_ssl:
            import ssl

            try:
                sock = ssl.wrap_socket(sock, server_hostname=host)
            except TypeError:
                sock = ssl.wrap_socket(sock)
            try:
                sock.settimeout(timeout_sec)
            except Exception:
                pass
            _kick()
        payload = body_bytes or b""
        if method == "GET":
            head = (
                "GET {} HTTP/1.0\r\n"
                "Host: {}\r\n"
                "Accept-Encoding: identity\r\n"
                "X-Remote-Test-Token: {}\r\n"
                "Connection: close\r\n"
                "\r\n"
            ).format(path, host, token)
            sock.send(head.encode())
        else:
            head = (
                "POST {} HTTP/1.0\r\n"
                "Host: {}\r\n"
                "Content-Type: application/json\r\n"
                "Content-Length: {}\r\n"
                "X-Remote-Test-Token: {}\r\n"
                "Connection: close\r\n"
                "\r\n"
            ).format(path, host, len(payload), token)
            sock.send(head.encode() + payload)
        raw = b""
        while len(raw) < 8192:
            _kick()
            try:
                piece = sock.recv(512)
            except Exception:
                break
            if not piece:
                break
            raw += piece
        sep = raw.find(b"\r\n\r\n")
        if sep < 0:
            status = _read_http_status(raw)
            text = raw
        else:
            status = _read_http_status(raw[:sep])
            text = raw[sep + 4 :]
        ok = status == 200
        _kick()
        return text, status
    except Exception as exc:
        log_error("HTTP {}: {}".format(method, exc))
        return None, 0
    finally:
        if not dns_failed and guard is not None:
            try:
                if ok:
                    guard.note_ok(host)
                else:
                    guard.note_fail(host)
            except Exception:
                pass
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass
        if guard is not None:
            try:
                guard.collect()
            except Exception:
                pass
        else:
            try:
                import gc

                gc.collect()
            except Exception:
                pass
        _kick()


def http_post_timed(path, payload, timeout_sec=EVENT_HTTP_TIMEOUT_SEC):
    """生ソケット POST。3 秒で必ず戻る。"""
    _kick()
    try:
        body = _json_dumps_safe(payload)
    except MemoryError as exc:
        log_error("event JSON mem: {}".format(exc))
        try:
            import gc

            gc.collect()
        except Exception:
            pass
        return None, 0
    except Exception as exc:
        log_error("event JSON: {}".format(exc))
        return None, 0
    if isinstance(body, str):
        try:
            body = body.encode()
        except Exception as exc:
            log_error("event encode: {}".format(exc))
            return None, 0
    text, status = _http_raw("POST", path, body, timeout_sec)
    if status:
        log("event HTTP {}".format(status))
    return text, status


def http_get(path):
    """命令と設定の取得。待ちは 3 秒。
    前後で WDT を給餌する。
    """
    _kick()
    text, status = _http_raw(
        "GET", path, None, EVENT_HTTP_TIMEOUT_SEC
    )
    _kick()
    return _decode_http(text), status


def _json_dumps_safe(payload):
    """絵文字などで dumps が落ちても ASCII に落とす。"""
    try:
        return json.dumps(payload)
    except Exception:
        pass
    safe = {}
    try:
        items = payload.items() if isinstance(payload, dict) else []
        for key, val in items:
            try:
                json.dumps({key: val})
                safe[key] = val
            except Exception:
                safe[key] = "DI detect"
        return json.dumps(safe)
    except Exception as exc:
        log_error("JSON encode: {}".format(exc))
        return "{}"


def http_post(path, payload):
    """心拍もイベントも 3 秒の生ソケット。"""
    _kick()
    text, status = http_post_timed(
        path, payload, EVENT_HTTP_TIMEOUT_SEC
    )
    _kick()
    if isinstance(text, bytes):
        text = _decode_http(text)
    return text, status


def set_ch_output(channel, on):
    """リレー出力と ch_states を同期更新。
    HIGH でコイルON・DO青LED点灯。
    CH1/CH2 が未生成でも公式 GPIO で作り直す。
    """
    gpio = CH_GPIO_MAP.get(channel)
    if gpio is None:
        log_error("CH{} は未定義 — 駆動しない".format(channel))
        return
    if channel not in CH_PINS:
        CH_PINS[channel] = Pin(gpio, Pin.OUT)
        log("CH{} GPIO{} を遅延生成".format(channel, gpio))
    if _do_guard and not _cutting:
        try:
            if not _do_guard.allow(channel, bool(on), time.ticks_ms()):
                on = False
        except Exception:
            pass
    level = _relay_gpio_level(channel, on)
    CH_PINS[channel].value(level)
    ch_states[str(channel)] = "on" if on else "off"
    log(
        "CH{} GPIO{} -> {} (logic {})".format(
            channel,
            gpio,
            "HIGH" if level else "LOW",
            "ON" if on else "OFF",
        )
    )


def read_di_state(di):
    """基板LEDの生値。点灯が on。接点の検知ではない。"""
    if di not in DI_PINS:
        return "off"
    raw = DI_PINS[di].value()
    if _di_active_low:
        return "on" if raw == 0 else "off"
    return "on" if raw == 1 else "off"


def read_logical_di(di):
    """LED生値を、検知の on/off に揃える。

    豊島邸の DI1 と DI2 は B接点（NC）。
    LED点灯は正常待機、消灯が検知。
    それ以外の端子は A接点（NO）のまま。
    """
    raw_on = read_di_state(di) == "on"
    table = getattr(config, "DI_CONTACT", None)
    try:
        triggered = di_is_triggered(raw_on, di, table)
    except Exception:
        triggered = (not raw_on) if int(di) in (1, 2) else raw_on
    return "on" if triggered else "off"


def _note_chatter_level(di, state):
    """張り付き監視。デバウンスの待ち時間は変えない。"""
    if _security is None:
        return
    try:
        _security.note_chatter_level(di, time.ticks_ms(), state)
    except Exception:
        pass


def _note_chatter_abort(di):
    if _security is None:
        return
    try:
        _security._note_chatter_abort(di, time.ticks_ms())
    except Exception:
        pass


def _flush_chatter_protect():
    """退避の開始と復帰を1回だけ送る。失敗したら残す。"""
    if _security is None:
        return
    guard = getattr(_security, "chatter", None)
    if guard is None:
        return
    try:
        events = guard.take_events()
    except Exception:
        return
    if not events:
        return
    sent = []
    failed = []
    building = _building()
    for event in events:
        if event.get("phase") == "enter":
            for ch in (1, 2, 3):
                try:
                    set_ch_output(ch, False)
                except Exception:
                    pass
        try:
            di = int(event.get("di") or 0)
        except Exception:
            di = 0
        try:
            sensor = _security.chatter_sensor_name(di, building)
        except Exception:
            sensor = "DI{}".format(di)
        payload = {
            "siteId": _site_id(),
            "deviceId": _device_id(),
            "di": di,
            "sensorName": sensor,
            "phase": event.get("phase") or "",
            "reason": event.get("reason") or "",
        }
        try:
            _text, status = http_post("/api/home/v1/chatter-protect", payload)
        except Exception:
            status = 0
        if status and 200 <= int(status) < 300:
            sent.append(event)
        else:
            failed.append(event)
    if failed:
        try:
            guard.restore_events(failed)
        except Exception:
            pass


def poll_inputs():
    """DI をハードデバウンスして更新（既定 100ms）。"""
    changed = False
    edges = []
    debounce_ms = int(
        getattr(config, "DI_DEBOUNCE_MS", DI_DEBOUNCE_MS)
    )
    for di in sorted(DI_PINS.keys()):
        state = read_logical_di(di)
        key = str(di)
        _note_chatter_level(di, state)
        if input_states[key] != state:
            time.sleep_ms(debounce_ms)
            if read_logical_di(di) != state:
                _note_chatter_abort(di)
                _note_chatter_level(di, read_logical_di(di))
                continue
            prev = input_states[key]
            input_states[key] = state
            changed = True
            edges.append((di, prev, state))
            log("DI{} {}".format(di, state.upper()))
    return changed, edges


def handle_security_di_edges(edges):
    """DI1/DI2 立上りを豊島邸コントローラへ渡す。"""
    global _security, _pending_events
    if _security is None:
        return
    building = _building()
    for di, prev, new in edges:
        if di not in (1, 2):
            continue
        if new != "on":
            if _security is not None:
                try:
                    _security.clear_event_ack(di)
                except Exception:
                    pass
            # 未送信の立上りは、接点が戻っても残す
        _security.on_di_edge(di, prev, new)


def _event_key(building, di):
    return "{}:{}".format(building, di)


def _forward_event(building, di, message):
    """DI 検知を即キューし、HB を待たず POST する。
    送信成功後は物理OFFまで同じ DI を再送しない。
    """
    global _pending_events
    try:
        if _security is not None and getattr(_security, "_event_acked", {}).get(di):
            log("event skip acked DI{}".format(di))
            return True
        for ev in _pending_events:
            if ev.get("building") == building and ev.get("di") == di:
                log("event already queued DI{}".format(di))
                _flush_pending_events()
                return False
        _pending_events.append(
            {
                "building": building,
                "di": di,
                "message": message,
            }
        )
        log("event queued: {}".format(message))
        _flush_pending_events()
        if _security is not None and getattr(_security, "_event_acked", {}).get(di):
            return True
        return False
    except Exception as exc:
        try:
            log_error("event forward: {}".format(exc))
        except Exception:
            pass
        return False


def _flush_pending_events():
    """キュー済み /event を即時送信する。成功分は必ず捨てる。"""
    global _pending_events
    if not _pending_events:
        return
    remain = []
    for ev in _pending_events:
        try:
            kick_watchdog(_wdt)
            ok = send_toyoshima_event(
                http_post,
                ev.get("building"),
                ev.get("di"),
                ev.get("message"),
                site_id=_site_id(),
                device_id=_device_id(),
            )
            if ok:
                log("event sent: {}".format(ev.get("message")))
                di = ev.get("di")
                if _security is not None and di is not None:
                    try:
                        _security.mark_event_acked(di)
                    except Exception:
                        pass
            else:
                remain.append(ev)
                log_error("event send failed: {}".format(ev.get("message")))
        except Exception as exc:
            remain.append(ev)
            log_error("event send exception: {}".format(exc))
    _pending_events = remain


async def _flush_pending_events_async():
    """create_task 用。HB 周期とは独立して再送する。"""
    try:
        _flush_pending_events()
    except Exception as exc:
        try:
            log_error("event flush async: {}".format(exc))
        except Exception:
            pass


async def event_retry_loop():
    """失敗した /event を 200ms 周期で再送する。5分 HB は使わない。"""
    while True:
        try:
            _flush_pending_events()
        except Exception as exc:
            log_error("event retry: {}".format(exc))
        await asyncio.sleep_ms(EVENT_RETRY_MS)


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


def _lan_link_up():
    """W5500 のリンクと自分のIP。
    外部への疎通確認はしない。
    """
    nic = _lan
    try:
        if nic is None or not nic.isconnected():
            return False
        cfg = nic.ifconfig()
        ip = cfg[0] if cfg else ""
        return bool(ip) and ip != "0.0.0.0"
    except Exception:
        return False


def _poll_lan_flap():
    """復帰が10秒以上なら、5分を待たず送る。
    失敗しても次の心拍に残す。
    """
    global _lan_was_up, _lan_down_ms, _pending_lan_flap_sec
    now = time.ticks_ms()
    link_up = _lan_link_up()
    elapsed = None
    if link_up and _lan_down_ms is not None:
        try:
            elapsed = time.ticks_diff(now, _lan_down_ms)
        except Exception:
            elapsed = None
    was, down, sec = observe_lan_link(
        _lan_was_up, _lan_down_ms, link_up, now, elapsed
    )
    _lan_was_up = was
    _lan_down_ms = down
    if sec is None:
        return False
    _pending_lan_flap_sec = int(sec)
    kick_watchdog(_wdt)
    try:
        return bool(send_heartbeat())
    except Exception as exc:
        log_error("lan flap hb: {}".format(exc))
        return False


def send_heartbeat():
    """起動直後＆5分周期 — 豊島邸 heartbeat API。"""
    global _last_hb_ok, _pending_lan_flap_sec
    try:
        building = _building()
        extra = {
            "firmware": getattr(
                config, "FIRMWARE_VERSION", FIRMWARE_LOGIC_VERSION
            ),
            "firmware_version": FIRMWARE_LOGIC_VERSION,
            "otaVersion": FIRMWARE_LOGIC_VERSION,
            "ota_engine": "stream",
            "chStates": dict(ch_states),
            "tenantId": getattr(config, "TENANT_ID", TENANT_ID),
            "uptime_sec": _uptime_sec(),
            "reset_reason": _reset_reason,
            "ip": get_ip(),
        }
        flap_sec = _pending_lan_flap_sec
        if _do_mod and _do_guard:
            try:
                extra.update(
                    _do_mod.health_payload(
                        _boot_ms,
                        _reset_reason,
                        _do_guard.pending_cuts(),
                    )
                )
            except Exception:
                pass
        # センサー検知は /event だけ。HB に DI 状態を載せない。
        if _kit:
            extra.update(_kit.payload_fields())
        if flap_sec is not None:
            attach_lan_flap(extra, flap_sec)
        payload = build_heartbeat_payload(
            building,
            site_id=_site_id(),
            device_id=_device_id(),
            extra=extra,
        )
        temp = payload.get("board_temp")
        if temp is not None:
            log("board_temp={:.1f}C".format(temp))
            if payload.get("overheat"):
                log("過熱フラグ — {}C超".format(BOARD_TEMP_OVERHEAT_C))
        log("heartbeat payload keys={}".format(list(payload.keys())))
        body, status = http_post(
            "/api/home/v1/toyoshima/heartbeat", payload
        )
        if status != 200:
            _last_hb_ok = False
            if _kit:
                _kit.note_heartbeat(False)
            else:
                set_rgb_status("error")
            log_error(
                "heartbeat HTTP {} — {}".format(
                    status, (body or "")[:120]
                )
            )
            return False
        _last_hb_ok = True
        _clear_health_cuts()
        if _kit:
            _kit.note_heartbeat(True)
        else:
            set_rgb_status("ok")
        log("heartbeat sent ({}) ONLINE".format(building))
        if flap_sec is not None:
            _pending_lan_flap_sec = None
        _stash_hb_command(body)
        if mark_boot_ok:
            try:
                mark_boot_ok(config)
            except Exception:
                pass
        # 応答 JSON を持ったまま受けると RAM が尽きる。
        # フラグが欠けても版の照会は行う。
        needs_ota = False
        if has_ota_update_from_body:
            try:
                needs_ota = bool(has_ota_update_from_body(body))
            except Exception:
                needs_ota = False
        body = None
        if ota_maybe_update:
            try:
                import gc

                gc.collect()
            except Exception:
                pass
            try:
                if needs_ota:
                    log("OTA update_required — stream")
                ota_maybe_update(
                    http_get,
                    config=config,
                    kick_wdt=lambda: kick_watchdog(_wdt),
                    reported_version=FIRMWARE_LOGIC_VERSION,
                )
            except Exception as ota_exc:
                log_error("OTA from HB: {}".format(ota_exc))
        return True
    except Exception as e:
        _last_hb_ok = False
        if _kit:
            _kit.note_heartbeat(False)
        else:
            set_rgb_status("error")
        log_error("heartbeat exception: {}".format(e))
        return False


def ensure_network_or_retry():
    """不通時は赤表示→再初期化。"""
    ip = get_ip()
    if ip:
        return ip
    set_rgb_status("error")
    log_error("ネットワーク不通 — 再接続を試行")
    kick_watchdog(_wdt)
    ifconfig = init_ethernet()
    ip = get_ip()
    if ip:
        log("再接続成功 IP={}".format(ip))
        if ifconfig:
            log(
                "  netmask: {}  gw: {}".format(
                    ifconfig[1], ifconfig[2]
                )
            )
        return ip
    set_rgb_status("error")
    return None


def _finish_link_cycle(sent_ok):
    """心拍1回を通信結果にする。
    5回でW5500を入れ直す。
    10回で基板を再起動する。
    """
    global _link_fails
    _link_fails, action = _note_link_result(
        _link_fails, bool(sent_ok)
    )
    if action == "ok":
        return action
    log("通信失敗 {}回".format(_link_fails))
    if action == "reinit":
        log("W5500をリセットしてDHCPを取り直す")
        try:
            _bring_nic(_lan)
        except Exception as exc:
            log_error("W5500: {}".format(exc))
    elif action == "reset":
        log_error("通信が10回続いたので再起動")
        try:
            import machine

            machine.reset()
        except Exception as exc:
            log_error("reset: {}".format(exc))
    return action


def poll_security_rules():
    """VPS から最新防犯ルール JSON を取得。"""
    global _security
    if _security is None:
        return
    site_id = getattr(
        config, "SECURITY_RULES_SITE_ID", "HOME-JP-TOYOSHIMA"
    )
    path = (
        "/api/home/v1/security-rules/firmware?siteId=" + site_id
    )
    body, status = http_get(path)
    if status != 200:
        return
    try:
        data = json.loads(body)
        rules = data.get("rules")
        if rules:
            _security.apply_rules(rules)
            log("security rules applied")
    except Exception as e:
        log_error("rules parse: {}".format(e))


def poll_command():
    """豊島専用キューを長待ち取得する。
    板橋 remote-test とは分離する。
    """
    device_id = _device_id()
    path = (
        "/api/home/v1/toyoshima/command?deviceId="
        + device_id
        + "&waitMs="
        + str(COMMAND_WAIT_MS)
    )
    body, status = http_get(path)
    if status == 403:
        log_error("AUTH 403 — REMOTE_TEST_TOKEN を確認")
        return None
    if status != 200 or not body:
        return None
    try:
        data = json.loads(body)
        if not isinstance(data, dict):
            return None
        return _extract_command_payload(data)
    except Exception:
        return None


def _extract_command_payload(data):
    """応答 JSON から手動命令だけ取り出す。"""
    if not isinstance(data, dict):
        return None
    cmd = str(data.get("command") or data.get("cmd") or "").strip()
    if not cmd:
        return None
    return data


def _stash_hb_command(body):
    """heartbeat 同梱の命令を次ループで実行する。"""
    global _pending_hb_cmd
    try:
        data = json.loads(body) if body else None
        payload = _extract_command_payload(data)
        if payload:
            _pending_hb_cmd = payload
            log("HB piggyback cmd={}".format(payload.get("command")))
    except Exception:
        pass


def _take_pending_hb_command():
    global _pending_hb_cmd
    payload = _pending_hb_cmd
    _pending_hb_cmd = None
    return payload


async def apply_manual_payload(payload):
    """手動の ON/OFF は昼夜を無視して即時に出す。
    センサー連動（sensor_far / sensor_near）は昼夜判定に従う。
    """
    if not payload:
        return
    cmd = str(payload.get("command") or payload.get("cmd") or "").strip()
    if not cmd:
        return
    try:
        duration_ms = int(payload.get("durationMs") or 0)
    except Exception:
        duration_ms = 0
    off = cmd in ("bulk_off", "light_all_off") or str(cmd).endswith("_off")
    sensor_cmd = cmd in (
        "sensor_far",
        "di1_alarm",
        "sensor_near",
        "di2_alarm",
    )
    if sensor_cmd and _security:
        handled = False
        try:
            handled = await _security.execute_manual_command(
                cmd, duration_ms
            )
        except Exception as cmd_exc:
            log_error("manual: {}".format(cmd_exc))
            handled = False
        if handled:
            log("sensor timer cmd={} ms={}".format(cmd, duration_ms))
            return
        blocked = False
        try:
            blocked = bool(_security._daytime_relay_blocked())
        except Exception:
            blocked = False
        if blocked:
            log("日中 — センサー命令のリレーを出さない")
            return
        await _fallback_sensor_hold(cmd, duration_ms)
        return
    raw_ch = payload.get("channels") or []
    near_cmd = cmd in ("sensor_near", "di2_alarm")
    allow_flash = True if not near_cmd else _sensor_near_allows_flash()
    forced = []
    if isinstance(raw_ch, list):
        for item in raw_ch:
            try:
                ch = int(item)
            except Exception:
                continue
            if ch < 1 or ch > 8:
                continue
            if near_cmd and ch == 3 and not allow_flash:
                continue
            set_ch_output(ch, not off)
            forced.append(ch)
    if near_cmd and not allow_flash and _building() != "detached":
        set_ch_output(3, False)
    if not forced:
        for ch in _channels_for_manual_cmd(cmd):
            if near_cmd and ch == 3 and not allow_flash:
                continue
            set_ch_output(ch, not off)
            forced.append(ch)
    log(
        "immediate relay cmd={} ch={} bypass=1".format(
            cmd, forced or "-"
        )
    )
    handled = False
    if _security:
        try:
            handled = await _security.execute_manual_command(
                cmd, duration_ms
            )
        except Exception as cmd_exc:
            log_error("manual: {}".format(cmd_exc))
            handled = False
    if not handled:
        await exec_manual_do(cmd, duration_ms)


async def _sleep_fed_ms(total_ms):
    """長い点灯待ちを 400ms に割る。
    合計秒数は変えない。
    """
    left = int(total_ms or 0)
    if left < 0:
        left = 0
    while left > 0:
        _kick()
        step = 400 if left >= 400 else left
        await asyncio.sleep_ms(step)
        left -= step
    _kick()


async def _fallback_sensor_hold(cmd, duration_ms):
    """コントローラがタイマーを持てないときの消灯。点いたままにしない。"""
    channels = [1]
    if cmd in ("sensor_near", "di2_alarm"):
        channels = [1, 2]
        if _sensor_near_allows_flash():
            channels.append(3)
        else:
            set_ch_output(3, False)
    for ch in channels:
        set_ch_output(ch, True)
    ms = int(duration_ms or 0)
    if ms < 1000:
        ms = 45000

    async def _off():
        try:
            await _sleep_fed_ms(ms)
        except Exception as exc:
            log_error("fallback off err: {}".format(exc))
        finally:
            for ch in channels:
                try:
                    set_ch_output(ch, False)
                except Exception as off_exc:
                    log_error("fallback off CH{}: {}".format(ch, off_exc))

    try:
        asyncio.create_task(_off())
    except Exception as exc:
        log_error("fallback task: {}".format(exc))
        await _off()


async def exec_manual_do(cmd, duration_ms=0):
    """コントローラ未初期化時の GPIO 直叩き。"""
    mapping = {
        "do1_on": (1, True),
        "do1_off": (1, False),
        "do2_on": (2, True),
        "do2_off": (2, False),
        "do3_on": (3, True),
        "do3_off": (3, False),
        "ch1_on": (1, True),
        "ch1_off": (1, False),
        "ch2_on": (2, True),
        "ch2_off": (2, False),
        "ch3_on": (3, True),
        "ch3_off": (3, False),
        "light1_on": (1, True),
        "light1_off": (1, False),
        "light2_on": (2, True),
        "light2_off": (2, False),
    }
    if cmd in mapping:
        ch, on = mapping[cmd]
        set_ch_output(ch, on)
        log("EXEC {} -> CH{} {}".format(cmd, ch, "ON" if on else "OFF"))
        if on and duration_ms > 0:
            await _sleep_fed_ms(int(duration_ms))
            set_ch_output(ch, False)
        return True
    if cmd in ("bulk_on", "light_all_on"):
        if _building() == "detached":
            set_ch_output(1, True)
            log("EXEC bulk_on detached CH1")
        else:
            set_ch_output(1, True)
            set_ch_output(2, True)
            set_ch_output(3, True)
            log("EXEC bulk_on CH1+CH2+CH3")
        if duration_ms > 0:
            await _sleep_fed_ms(int(duration_ms))
            set_ch_output(1, False)
            if _building() != "detached":
                set_ch_output(2, False)
                set_ch_output(3, False)
        return True
    if cmd in ("bulk_off", "light_all_off"):
        set_ch_output(1, False)
        set_ch_output(2, False)
        if _building() != "detached":
            set_ch_output(3, False)
        log("EXEC bulk_off CH1+CH2+CH3")
        return True
    if cmd in ("sensor_far", "di1_alarm", "sensor_near", "di2_alarm"):
        di = 2 if cmd in ("sensor_near", "di2_alarm") else 1
        if _security is not None and _security._chatter_blocks(di):
            log("EXEC {} skipped silent retreat".format(cmd))
            return True
        await _fallback_sensor_hold(cmd, duration_ms)
        log("EXEC {} hold {}ms".format(cmd, duration_ms))
        return True
    if cmd in ("flash_test", "patlite_test"):
        ch = 2 if _building() == "detached" else 3
        ms = duration_ms if duration_ms > 0 else 15000
        set_ch_output(ch, True)
        log("EXEC {} CH{} {}ms".format(cmd, ch, ms))
        await _sleep_fed_ms(int(ms))
        set_ch_output(ch, False)
        return True
    return False


def _ensure_rgb_direct():
    """セーフモード用に neopixel を直接確保する。"""
    global _rgb
    if _rgb is not None:
        return
    try:
        import neopixel

        _rgb = neopixel.NeoPixel(
            Pin(int(getattr(config, "RGB_LED_PIN", 2))),
            int(getattr(config, "RGB_LED_COUNT", 1)),
        )
    except Exception:
        _rgb = None


def _safe_mode_heartbeat(reason):
    """セーフモードを VPS へ知らせる（失敗は無視）。"""
    try:
        payload = build_heartbeat_payload(
            _building(),
            site_id=_site_id(),
            device_id=_device_id(),
            extra={
                "firmware": getattr(config, "FIRMWARE_VERSION", "safe-mode"),
                "firmware_version": FIRMWARE_LOGIC_VERSION,
                "safe_mode": True,
                "safe_mode_reason": str(reason)[:180],
                "uptime_sec": _uptime_sec(),
                "ip": get_ip(),
            },
        )
        _body, status = http_post(
            "/api/home/v1/toyoshima/heartbeat", payload
        )
        return status == 200, _body
    except Exception as exc:
        log_error("safe heartbeat: {}".format(exc))
        return False, None


def _safe_mode_loop(reason):
    """
    赤ランプで固まらせず OTA 待機へ退避する最終防衛線。
    LAN と WDT を維持し、修正版ファームを遠隔で受け取る。
    """
    global SAFE_MODE, SAFE_MODE_REASON, _wdt
    SAFE_MODE = True
    SAFE_MODE_REASON = str(reason)
    log_error("セーフモード移行: {}".format(SAFE_MODE_REASON))
    log("LAN と OTA 待機のみ継続する（橙点滅）")

    if _wdt is None:
        try:
            _wdt = init_watchdog(
                int(getattr(config, "WDT_TIMEOUT_MS", WDT_TIMEOUT_MS))
            )
        except Exception as exc:
            log_error("safe WDT: {}".format(exc))
    _ensure_rgb_direct()

    try:
        for ch in list(CH_PINS.keys()):
            try:
                CH_PINS[ch].value(_relay_gpio_level(ch, False))
            except Exception:
                pass
    except Exception:
        pass

    cycle = 0
    _install_dns_cache()
    while True:
        kick_watchdog(_wdt)
        set_rgb_status("safe")
        try:
            if not get_ip():
                init_ethernet()
        except Exception as exc:
            log_error("safe LAN: {}".format(exc))
        sent_ok = False
        if get_ip():
            ok, body = _safe_mode_heartbeat(SAFE_MODE_REASON)
            sent_ok = bool(ok)
            if ota_maybe_update:
                try:
                    ota_maybe_update(
                        http_get,
                        config=config,
                        kick_wdt=lambda: kick_watchdog(_wdt),
                        reported_version=FIRMWARE_LOGIC_VERSION,
                    )
                except Exception as exc:
                    log_error("safe OTA: {}".format(exc))
            log("safe cycle {} hb={}".format(cycle, "ok" if ok else "ng"))
        _finish_link_cycle(sent_ok)
        cycle += 1
        guard = _load_netguard()
        if guard is not None:
            guard.sleep_fed(30000, lambda: kick_watchdog(_wdt))
        else:
            left = 30000
            while left > 0:
                kick_watchdog(_wdt)
                step = 400 if left >= 400 else left
                time.sleep_ms(step)
                left -= step


async def async_main():
    global _security, _wdt

    building = _building()
    label = (
        "母屋（主装置・8回路）"
        if building == "main"
        else "はなれ（子機・6回路）"
    )
    log("豊島邸 {} 起動".format(label))
    log(
        "TENANT={} SITE={} DEVICE={}".format(
            getattr(config, "TENANT_ID", TENANT_ID),
            _site_id(),
            _device_id(),
        )
    )
    log(
        "fw={} logic={} debounce={}ms waitMs={}".format(
            getattr(config, "FIRMWARE_VERSION", "?"),
            FIRMWARE_LOGIC_VERSION,
            getattr(config, "DI_DEBOUNCE_MS", DI_DEBOUNCE_MS),
            COMMAND_WAIT_MS,
        )
    )

    log(
        "relay pinmap CH1=GPIO{} CH2=GPIO{} CH3=GPIO{}".format(
            CH_GPIO_MAP.get(1), CH_GPIO_MAP.get(2), CH_GPIO_MAP.get(3)
        )
    )

    init_rgb_led()
    set_rgb_status("boot")

    wdt_ms = int(getattr(config, "WDT_TIMEOUT_MS", WDT_TIMEOUT_MS))
    _wdt = init_watchdog(wdt_ms)
    kick_watchdog(_wdt)
    _install_dns_cache()

    _boot_do_off()

    for di in sorted(DI_PINS.keys()):
        input_states[str(di)] = read_logical_di(di)

    ifconfig = init_ethernet(hard_reset=True)
    kick_watchdog(_wdt)
    if _kit:
        try:
            _kit.http_get = http_get
            _kit.kick_wdt = lambda: kick_watchdog(_wdt)
            _kit.run_lan(bool(get_ip()))
            if get_ip():
                _kit.run_ota()
        except Exception as kit_exc:
            log_error("kitting lan: {}".format(kit_exc))
    if ota_maybe_update and get_ip():
        try:
            ota_maybe_update(
                http_get,
                config=config,
                kick_wdt=lambda: kick_watchdog(_wdt),
                reported_version=FIRMWARE_LOGIC_VERSION,
            )
        except Exception as ota_exc:
            log_error("boot OTA: {}".format(ota_exc))
    ip = get_ip()
    if ip:
        log("IP address: {}".format(ip))
        if ifconfig:
            log(
                "  netmask: {}  gw: {}".format(
                    ifconfig[1], ifconfig[2]
                )
            )
    else:
        if not _kit:
            set_rgb_status("error")
        log_error("Ethernet 未接続 — PoE/LAN・DHCP/固定IPを確認")

    try:
        if building == "detached":
            _security = ToyoshimaDetachedController(
                set_ch_output, _forward_event
            )
            log("はなれ 道路側/通路側センサー制御を有効化")
        else:
            _security = ToyoshimaMainHouseController(
                set_ch_output, _forward_event
            )
            log("母屋 遠近ビームセンサー制御を有効化")
        _security.set_di_reader(read_logical_di)
        log("beam DI1/DI2 NC (LED on=idle)")
        try:
            bind_fan_output(set_ch_output)
        except Exception as fan_bind_exc:
            log_error("fan bind: {}".format(fan_bind_exc))
    except Exception as ctrl_exc:
        _security = None
        log_error("センサー制御初期化: {}".format(ctrl_exc))
        _safe_mode_loop("controller: {}".format(ctrl_exc))
        return

    try:
        poll_security_rules()
    except Exception as rules_exc:
        log_error("初回 rules 同期: {}".format(rules_exc))

    poll_interval_sec = int(config.POLL_INTERVAL_SEC)
    heartbeat_interval_sec = int(
        getattr(
            config, "HEARTBEAT_INTERVAL_SEC", HEARTBEAT_INTERVAL_SEC
        )
    )
    if heartbeat_interval_sec < poll_interval_sec:
        heartbeat_interval_sec = poll_interval_sec
    heartbeat_interval_ms = heartbeat_interval_sec * 1000
    rules_sync_every = int(
        getattr(config, "SECURITY_RULES_SYNC_EVERY", 10)
    )
    poll_counter = 0

    # 起動時だけ NTP。以降は 6 時間ごと。
    # settime は UTC のまま。判定は +32400。
    _maybe_sync_ntp(True)

    # 起動直後に 1 発目 heartbeat を即時送信（0 秒・待機ループ前）
    kick_watchdog(_wdt)
    log("boot heartbeat (0 sec) — before poll loop")
    sent_ok = False
    if get_ip():
        try:
            sent_ok = bool(
                send_heartbeat_with_retry(
                    send_heartbeat,
                    kick_wdt=lambda: kick_watchdog(_wdt),
                )
            )
        except Exception as e:
            log_error("boot heartbeat exception: {}".format(e))
    else:
        if not _kit:
            set_rgb_status("error")
    _finish_link_cycle(sent_ok)

    log(
        "polling start (poll {} sec / heartbeat {} sec)".format(
            poll_interval_sec, heartbeat_interval_sec
        )
    )
    next_heartbeat_ms = time.ticks_add(
        time.ticks_ms(), heartbeat_interval_ms
    )
    net_retry_every = 20
    net_retry_counter = 0

    try:
        asyncio.create_task(event_retry_loop())
        log("event retry loop start ({} ms)".format(EVENT_RETRY_MS))
    except Exception as ev_exc:
        log_error("event retry start: {}".format(ev_exc))

    # 起動時に検知中の DI だけ、次の周回で立上りにする。
    # B接点の LED 点灯は正常待機なので対象外。
    try:
        held = release_boot_latch(
            input_states, lambda di: read_logical_di(di) == "on"
        )
        if held:
            log("boot DI active {}".format(held))
    except Exception as boot_di_exc:
        log_error("boot DI latch: {}".format(boot_di_exc))

    while True:
        kick_watchdog(_wdt)
        _enforce_do_limits()

        # DI を HTTP より先に読む。GPIO キックは同期。
        try:
            tick_board_fan_control(
                set_ch_output, available_chs=list(CH_PINS.keys())
            )
        except Exception as fan_exc:
            log_error("fan tick: {}".format(fan_exc))

        try:
            changed, edges = poll_inputs()
            if edges:
                handle_security_di_edges(edges)
            _flush_chatter_protect()
            # create_task した /event を HB より先に走らせる
            await asyncio.sleep_ms(0)
        except Exception as di_exc:
            log_error("DI 処理: {}".format(di_exc))

        try:
            if _pending_events:
                _flush_pending_events()
                asyncio.create_task(_flush_pending_events_async())
        except Exception as flush_exc:
            log_error("event flush: {}".format(flush_exc))
            _flush_pending_events()

        net_retry_counter += 1
        if net_retry_counter >= net_retry_every:
            net_retry_counter = 0
            if not get_ip():
                ensure_network_or_retry()

        poll_counter += 1
        if poll_counter >= rules_sync_every:
            poll_counter = 0
            try:
                poll_security_rules()
            except Exception as rules_exc:
                log_error("rules 同期: {}".format(rules_exc))

        try:
            payload = poll_command()
            if not payload:
                payload = _take_pending_hb_command()
            if payload:
                await apply_manual_payload(payload)
        except Exception as cmd_exc:
            log_error("命令処理: {}".format(cmd_exc))

        flap_sent = False
        try:
            flap_sent = bool(_poll_lan_flap())
        except Exception as lan_exc:
            log_error("lan watch: {}".format(lan_exc))
        now = time.ticks_ms()
        if flap_sent:
            next_heartbeat_ms = time.ticks_add(
                now, heartbeat_interval_ms
            )
        elif time.ticks_diff(now, next_heartbeat_ms) >= 0:
            if not get_ip():
                ensure_network_or_retry()
            # NTP は 6 時間ごと。失敗してもリレーは続ける。
            # settime 後の RTC は UTC。判定は +32400。
            _maybe_sync_ntp(False)
            # 失敗時は 10 秒×最大 3 回。
            # 全滅しても次の 5 分周期まで待つ。
            sent_ok = False
            try:
                _flush_pending_events()
                sent_ok = bool(
                    send_heartbeat_with_retry(
                        send_heartbeat,
                        kick_wdt=lambda: kick_watchdog(_wdt),
                    )
                )
            except Exception as e:
                log_error("heartbeat exception: {}".format(e))
            _finish_link_cycle(sent_ok)
            if not _last_hb_ok:
                if _kit:
                    _kit.note_heartbeat(False)
            next_heartbeat_ms = time.ticks_add(
                now, heartbeat_interval_ms
            )
        if _kit:
            _kit.tick()
        elif not get_ip():
            set_rgb_status("error")
        elif _last_hb_ok:
            set_rgb_status("ok")
        else:
            set_rgb_status("boot")

        await asyncio.sleep_ms(LOOP_IDLE_MS)


def run():
    """どんな例外でも赤固定にせずセーフモードへ退避する。"""
    # 起動待ちは 400ms 刻み。1 秒の sleep は使わない。
    try:
        guard = _load_netguard()
        if guard is not None:
            guard.sleep_fed(2000, None)
        else:
            left = 2000
            while left > 0:
                step = 400 if left >= 400 else left
                time.sleep_ms(step)
                left -= step
    except Exception:
        pass
    try:
        import tisly_usb_safe

        tisly_usb_safe.arm()
    except ImportError:
        try:
            from lib import tisly_usb_safe

            tisly_usb_safe.arm()
        except Exception:
            pass
    except Exception:
        pass
    if SAFE_MODE or ToyoshimaMainHouseController is None:
        _safe_mode_loop(SAFE_MODE_REASON or "起動時ガード")
        return
    try:
        asyncio.run(async_main())
    except Exception as exc:
        log_error("main 異常終了: {}".format(exc))
        _safe_mode_loop("main: {}".format(exc))


# 実機は main.py として直接実行される（import 形態でも起動する）
if __name__ in ("__main__", "main"):
    run()
