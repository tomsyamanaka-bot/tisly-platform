"""

TiSLY Remote Test — 最小ファームウェア



Waveshare RP2350-POE-ETH-8DI-8RO / MicroPython v1.28.0

PoE 起動 → Ethernet 初期化 → 3 秒ごとに命令取得・DI読取 / 300 秒ごとに heartbeat → CH1〜CH8 ON/OFF 実行

※ 豊島邸本番書き込みは main_toyoshima.py を
  tools/flash_rp2350.py が main.py として転送する。

"""



import json

import time

try:
    import uasyncio as asyncio
except ImportError:
    import asyncio

from machine import Pin

import config
from security_light import SecurityLightController
from security_light import is_vps_sensor_command

try:
    from toyoshima_security import send_heartbeat_with_retry
except ImportError:
    send_heartbeat_with_retry = None

# VPS 手動防犯ライト命令（security_light.py と同期）
SECURITY_LIGHT_COMMANDS = (
    "light_24v_on",
    "light_24v_off",
    "light_24v_strobe",
    "light_100v_on",
    "light_100v_off",
    "light_all_on",
    "light_all_off",
)



try:

    import urequests

except ImportError:

    urequests = None

try:
    from lib.tisly_chatter_guard import is_triggered as _contact_triggered
except ImportError:
    def _contact_triggered(raw_on, contact="NC"):
        # ライブラリが無いときの同じ判定。
        # 未指定は B接点。点灯は正常待機。
        # 消灯は反応と断線。明示の NO だけ逆。
        led = bool(raw_on)
        if contact is None:
            text = ""
        else:
            text = str(contact).strip().upper()
        if text in ("NO", "A", "A接点"):
            return led
        return not led

try:
    from tisly_ota import has_ota_update_from_body
    from tisly_ota import local_version as ota_local_version
    from tisly_ota import mark_boot_ok
    from tisly_ota import maybe_update as ota_maybe_update
except ImportError:
    try:
        from lib.tisly_ota import has_ota_update_from_body
        from lib.tisly_ota import local_version as ota_local_version
        from lib.tisly_ota import mark_boot_ok
        from lib.tisly_ota import maybe_update as ota_maybe_update
    except ImportError:
        has_ota_update_from_body = None
        ota_local_version = None
        mark_boot_ok = None
        ota_maybe_update = None

try:
    from tisly_self_test import get_runner as get_kitting_runner
except ImportError:
    get_kitting_runner = None

# 11番ルール: 物理 WDT。lib が無い実機でも同じ動きにする。
try:
    from tisly_wdt import arm_socket_timeout
    from tisly_wdt import init_watchdog
    from tisly_wdt import kick_watchdog
except ImportError:
    try:
        from lib.tisly_wdt import arm_socket_timeout
        from lib.tisly_wdt import init_watchdog
        from lib.tisly_wdt import kick_watchdog
    except ImportError:
        def init_watchdog(timeout_ms=None):
            ms = int(8000 if timeout_ms is None else timeout_ms)
            if ms > 8000:
                ms = 8000
            try:
                from machine import WDT
                return WDT(timeout=ms)
            except Exception:
                return None

        def kick_watchdog(wdt):
            if wdt is None:
                return
            try:
                wdt.feed()
            except Exception:
                pass

        def arm_socket_timeout(seconds=None):
            try:
                import socket
                socket.setdefaulttimeout(1 if seconds is None else seconds)
            except Exception:
                pass



# --- W5500 SPI ピン（Waveshare 02_MQTT サンプル準拠・要 lib/） ---

W5500_SPI_ID = 0

W5500_SCK = 34

W5500_MOSI = 35

W5500_MISO = 36

W5500_CS = 33

W5500_RST = 25



CH_PINS = {}

for ch, gpio in config.CH_GPIO.items():

    pin = Pin(gpio, Pin.OUT)

    pin.value(0)

    CH_PINS[ch] = pin



DI_PINS = {}

_di_active_low = bool(getattr(config, "DI_ACTIVE_LOW", True))

_di_pull = Pin.PULL_UP if _di_active_low else Pin.PULL_DOWN

for di, gpio in config.DI_GPIO.items():

    DI_PINS[di] = Pin(gpio, Pin.IN, _di_pull)



ch_states = {

    "1": "off",

    "2": "off",

    "3": "off",

    "4": "off",

    "5": "off",

    "6": "off",

    "7": "off",

    "8": "off",

}



input_states = {

    "1": "off",

    "2": "off",

    "3": "off",

    "4": "off",

    "5": "off",

    "6": "off",

    "7": "off",

    "8": "off",

}



_lan = None

_security = None

_kit = None

_wdt = None


def _kick_wdt():
    """ループが生存しているときだけ番犬を給餌する。"""
    kick_watchdog(_wdt)
    _enforce_do_limits()


def log(msg):

    print("[tisly]", msg)





def log_error(msg):

    print("[tisly] error:", msg)





def _wait_lan(lan, timeout_sec=15):

    deadline = time.ticks_add(time.ticks_ms(), int(timeout_sec * 1000))

    while time.ticks_diff(deadline, time.ticks_ms()) > 0:

        if lan.isconnected():

            return True

        _kick_wdt()

        time.sleep_ms(200)

    return lan.isconnected()





def init_ethernet():

    """W5500 / network.LAN / WIZNET5K の順で Ethernet を初期化。"""

    global _lan



    log("Ethernet init")



    # 1) Waveshare 同梱 MicroPython の network.LAN()（推奨）

    try:

        import network



        if hasattr(network, "LAN"):

            lan = network.LAN()

            if not lan.isconnected():

                lan.active(True)

                _wait_lan(lan)

            if lan.isconnected():

                _lan = lan

                return lan.ifconfig()

    except Exception as e:

        log_error("network.LAN: {}".format(e))



    # 2) MicroPython network.WIZNET5K + W5500 SPI

    try:

        import network

        from machine import SPI



        if hasattr(network, "WIZNET5K"):

            spi = SPI(

                W5500_SPI_ID,

                baudrate=20_000_000,

                polarity=0,

                phase=0,

                sck=Pin(W5500_SCK),

                mosi=Pin(W5500_MOSI),

                miso=Pin(W5500_MISO),

            )

            nic = network.WIZNET5K(spi, Pin(W5500_CS), Pin(W5500_RST))

            nic.active(True)

            try:

                nic.ifconfig("dhcp")

            except TypeError:

                nic.ifconfig(["0.0.0.0", "255.255.255.0", "0.0.0.0", "8.8.8.8"])

            _wait_lan(nic)

            if nic.isconnected():

                _lan = nic

                return nic.ifconfig()

    except Exception as e:

        log_error("network.WIZNET5K: {}".format(e))



    # 3) Waveshare lib/ の ethernet_init（02_MQTT サンプル）

    try:

        from ethernet_init import ethernet_init  # noqa: F401 — lib/ 内モジュール



        ifconfig = ethernet_init(kick=_kick_wdt)

        if ifconfig and ifconfig[0] and ifconfig[0] != "0.0.0.0":

            return ifconfig

    except ImportError:

        pass

    except Exception as e:

        log_error("ethernet_init: {}".format(e))



    return None





def get_ip():

    if _lan is not None:

        try:

            if _lan.isconnected():

                cfg = _lan.ifconfig()

                if cfg and cfg[0] and cfg[0] != "0.0.0.0":

                    return cfg[0]

        except Exception:

            pass



    try:

        import socket



        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)

        try:

            s.connect(("8.8.8.8", 80))

            ip = s.getsockname()[0]

            if ip and ip != "0.0.0.0":

                return ip

        finally:

            s.close()

    except Exception as e:

        log_error("IP detect: {}".format(e))



    return None





def _http_headers(content_type=None):

    headers = {"X-Remote-Test-Token": config.REMOTE_TEST_TOKEN}

    if content_type:

        headers["Content-Type"] = content_type

    return headers



def http_get(path):
    """命令と予備の取得。待ちは 4 秒で必ず戻る。

    urequests が timeout を受け取れない版でも、
    例外は捕まえて次のループでやり直す。
    WDT の 8 秒より短いので、詰まりでは落ちない。
    """
    if urequests is None:
        log_error("urequests 未インストール — Thonny ツール → パッケージ → urequests")
        return None, 0
    _kick_wdt()
    arm_socket_timeout(4)
    url = config.API_BASE.rstrip("/") + path
    res = None
    try:
        headers = _http_headers()
        try:
            res = urequests.get(url, headers=headers, timeout=4)
        except TypeError:
            res = urequests.get(url, headers=headers)
        status = res.status_code
        body = res.text
        return body, status
    except OSError as e:
        log_error("HTTP: {}".format(e))
        return None, 0
    except Exception as e:
        log_error("HTTP: {}".format(e))
        return None, 0
    finally:
        if res:
            try:
                res.close()
            except Exception:
                pass
        _kick_wdt()





def http_post(path, payload):

    if urequests is None:

        log_error("urequests 未インストール — Thonny ツール → パッケージ → urequests")

        return None, 0



    url = config.API_BASE.rstrip("/") + path

    _kick_wdt()
    arm_socket_timeout(4)
    res = None

    try:

        body = json.dumps(payload)
        # 文字数ではなくバイト長で送る。
        # 日本語で JSON が途中で切れない。
        if isinstance(body, str):
            body = body.encode("utf-8")

        headers = _http_headers("application/json")
        try:
            res = urequests.post(
                url, headers=headers, data=body, timeout=_relay_timeout()
            )
        except TypeError:
            res = urequests.post(url, headers=headers, data=body)

        status = res.status_code

        text = res.text

        return text, status

    except OSError as e:

        log_error("HTTP POST: {}".format(e))

        return None, 0

    except Exception as e:

        log_error("HTTP POST: {}".format(e))

        return None, 0

    finally:
        if res:
            try:
                res.close()
            except Exception:
                pass
        _kick_wdt()





def read_di_state(di):

    raw = DI_PINS[di].value()

    if _di_active_low:

        return "on" if raw == 0 else "off"

    return "on" if raw == 1 else "off"



def _itabashi_contact(di):

    """DI1 と DI2 は B接点（NC）。

    基板LEDの点灯が正常待機。
    検知と断線は LED の消灯。
    config.py は OTA で置換しない。
    残った A接点より、この指定を優先する。
    表に無い端子の初期も B接点（NC）。
    表へ書いた NO だけ A接点のまま残す。
    """

    try:

        num = int(di)

    except Exception:

        num = 0

    if num in (1, 2):

        return "NC"

    table = getattr(config, "DI_CONTACT", None)

    if isinstance(table, dict):

        raw = table.get(di, table.get(str(di)))

        if raw:

            return raw

    return "NC"



def logical_di_state(di):

    """LED生値を検知の on/off に揃える。

    板橋の DI1 と DI2 は B接点（NC）。
    LED点灯が正常待機、消灯が検知。
    ChatterGuard へはこの結果だけを渡す。
    """

    raw_on = read_di_state(di) == "on"

    if _contact_triggered(raw_on, _itabashi_contact(di)):

        return "on"

    return "off"





def _note_chatter_level(di, state):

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

    """退避の開始と復帰を社内へ1回送る。電気錠は切らない。"""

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

    failed = []

    for event in events:

        if event.get("phase") == "enter":

            try:

                _security.silence_for_chatter()

            except Exception:

                pass

        try:

            di = int(event.get("di") or 0)

        except Exception:

            di = 0

        try:

            sensor = _security.chatter_sensor_name(di)

        except Exception:

            sensor = "DI{}".format(di)

        payload = {

            "siteId": getattr(config, "SITE_ID", ""),

            "deviceId": getattr(config, "DEVICE_ID", ""),

            "di": di,

            "sensorName": sensor,

            "phase": event.get("phase") or "",

            "reason": event.get("reason") or "",

        }

        status = 0

        try:

            _text, status = http_post("/api/home/v1/chatter-protect", payload)

        except Exception:

            status = 0

        if not status or int(status) < 200 or int(status) >= 300:

            failed.append(event)

    if failed:

        try:

            guard.restore_events(failed)

        except Exception:

            pass



def poll_inputs():

    """DI1〜DI8をデバウンスして更新（既定 50ms・確定は security_light 側）。"""

    changed = False

    edges = []

    debounce_ms = int(getattr(config, "DI_DEBOUNCE_MS", 50))

    for di in sorted(DI_PINS.keys()):

        state = logical_di_state(di)

        key = str(di)

        _note_chatter_level(di, state)

        if input_states[key] != state:

            time.sleep_ms(debounce_ms)

            if logical_di_state(di) != state:

                _note_chatter_abort(di)

                _note_chatter_level(di, logical_di_state(di))

                continue

            prev = input_states[key]

            input_states[key] = state

            changed = True

            edges.append((di, prev, state))

            log("DI{} {}".format(di, state.upper()))

    return changed, edges


def _relay_gpio_level(channel, on):
    """論理ON/OFFをGPIOレベルへ変換する。
    Waveshare 8RO は HIGH=コイルON。
    CH_INVERT / RO_ACTIVE_LOW 時のみ反転する。
    """
    invert = False
    invert_map = getattr(config, "CH_INVERT", None)
    if invert_map:
        invert = bool(invert_map.get(channel, False))
    if bool(getattr(config, "RO_ACTIVE_LOW", False)):
        invert = not invert
    if invert:
        return 0 if on else 1
    return 1 if on else 0


# 板橋自宅: DO2/DO3 は防犯ライト。CH1 は電気錠ワンショットのまま。
# config.py は OTA で上書きしないため、古い割当でも GPIO18/19 に直す。
ITABASHI_DO_LIGHT_GPIO = {
    2: 18,
    3: 19,
}


def ensure_itabashi_light_pin(channel):
    """DO2/DO3 の Pin を公式 GPIO に揃える。"""
    expected = ITABASHI_DO_LIGHT_GPIO.get(channel)
    if expected is None:
        return
    gpio_map = getattr(config, "CH_GPIO", None)
    mapped = gpio_map.get(channel) if isinstance(gpio_map, dict) else None
    if channel in CH_PINS and mapped == expected:
        return
    try:
        CH_PINS[channel] = Pin(expected, Pin.OUT)
        if isinstance(gpio_map, dict):
            gpio_map[channel] = expected
        log("itabashi DO{} rebind GPIO{}".format(channel, expected))
    except Exception as exc:
        log_error("itabashi DO{} rebind: {}".format(channel, exc))


def set_ch_output(channel, on):
    """リレー出力と ch_states を同期更新。
    板橋 DO2=GPIO18 / DO3=GPIO19 を明示駆動。
    CH1 電気錠の GPIO はここでは付け替えない。
    """
    ensure_itabashi_light_pin(channel)
    if channel not in CH_PINS:
        return
    gpio = config.CH_GPIO.get(channel)
    expected = ITABASHI_DO_LIGHT_GPIO.get(channel)
    if expected is not None and gpio != expected:
        log_error(
            "CH{} GPIO mismatch expected {} got {}".format(
                channel, expected, gpio
            )
        )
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
        "CH{} GPIO{} → {} (logic {})".format(
            channel,
            gpio,
            "HIGH" if level else "LOW",
            "ON" if on else "OFF",
        )
    )


def handle_security_di_edges(edges):

    """DI1/DI2 立上り — security_light 側で 50ms 継続 ON 確定。"""

    global _security

    if _security is None:

        return

    for di, prev, new in edges:

        if di in (1, 2):

            _security.on_di_edge(di, prev, new)





def _read_board_temp_local():
    """
    板橋実機向け ADC4 フォールバック。
    CORE_TEMP が無い場合は ch4 を読む。
    """
    try:
        import machine
        adc_cls = machine.ADC
        core = getattr(adc_cls, "CORE_TEMP", None)
        adc = adc_cls(core) if core is not None else adc_cls(4)
        conv = 3.3 / 65535
        total = 0
        for _i in range(4):
            total += adc.read_u16()
        reading = (total / 4) * conv
        temp = round(27 - (reading - 0.706) / 0.001721, 1)
        if temp < -40 or temp > 125:
            return None
        return temp
    except Exception:
        return None


def _itabashi_logic_version():
    """動いている 1.6 系の版。config.py の古い版は使わない。"""
    try:
        import security_light
        ver = str(
            getattr(security_light, "FIRMWARE_LOGIC_VERSION", "") or ""
        ).strip()
        if ver:
            return ver
    except Exception:
        pass
    if ota_local_version:
        try:
            saved = str(ota_local_version(config) or "").strip()
            if saved:
                return saved
        except Exception:
            pass
        return str(getattr(config, "FIRMWARE_VERSION", "1.6.15") or "")


def _sync_itabashi_clock():
    """NTP で UTC を合わせる。失敗しても通知とリレーは続ける。

    9 時間は時計へ足さない。判定側が毎回 +32400 する。
    """
    if _security is None:
        return False
    _kick_wdt()
    try:
        ok = bool(_security.sync_ntp_clock())
    except Exception as exc:
        log_error("NTP: {}".format(exc))
        ok = False
    _kick_wdt()
    return ok


def _run_stream_ota(reason):
    """起動直後と 5 分心拍で stream 更新を確認する。

    受信・書込・構文検査の前後は OTA 側が WDT を給餌する。
    config.py は置換対象に入らない。
    """
    if not ota_maybe_update:
        return
    try:
        import gc
        gc.collect()
    except Exception:
        pass
    _kick_wdt()
    try:
        log("OTA check ({}) engine=stream".format(reason))
        ota_maybe_update(
            http_get,
            config=config,
            kick_wdt=_kick_wdt,
            reported_version=_itabashi_logic_version(),
        )
    except Exception as ota_exc:
        log_error("OTA {}: {}".format(reason, ota_exc))
    _kick_wdt()


def send_heartbeat():

    try:
        _sync_itabashi_clock()
        return _send_heartbeat_once()

    except Exception as e:

        log_error("heartbeat exception: {}".format(e))

        return False



def _send_heartbeat_once():

    path = "/api/remote-test/heartbeat"

    payload = {

        "firmware": _itabashi_logic_version(),

        "firmware_version": _itabashi_logic_version(),
        "otaVersion": _itabashi_logic_version(),
        "ota_engine": "stream",

        "chStates": dict(ch_states),

        "inputStates": dict(input_states),

    }
    try:
        import mmwave_gpio44
        payload.update(mmwave_gpio44.diagnostic())
    except Exception as exc:
        payload["gpio44"] = None
        payload["gpio44Level"] = None
        payload["gpio44Error"] = "{}".format(exc)[:120]
    if _kit:
        payload.update(_kit.payload_fields())

    # 豊島と同じ換算でチップ温度を載せる
    # import 失敗時も ADC4 を読む
    temp = None
    try:
        from toyoshima_security import read_board_temperature_c
        temp = read_board_temperature_c()
    except Exception:
        temp = None
    if temp is None:
        temp = _read_board_temp_local()
    if temp is not None:
        payload["board_temp"] = temp
        payload["boardTemp"] = temp
        # 45℃で RO8 ファンON、40℃でOFF
        fan_on = False
        try:
            from toyoshima_security import apply_board_fan_control
            fan_on = apply_board_fan_control(
                temp, set_ch=set_ch_output, fan_ch=8
            )
        except Exception:
            fan_on = False
        payload["fan_on"] = fan_on
        payload["cooling_fan"] = fan_on

    try:
        payload.update(_health_fields())
    except Exception:
        pass

    log("heartbeat payload={}".format(json.dumps(payload)))

    body, status = http_post(path, payload)



    if status == 403:

        log_error("AUTH 403 — config.REMOTE_TEST_TOKEN を VPS .env と一致させてください")

        return False

    if status != 200:

        log_error("heartbeat HTTP {} — {}".format(status, (body or "")[:120]))
        if _kit:
            _kit.note_heartbeat(False)
        return False



    log("heartbeat status={}".format(status))

    log("heartbeat sent")
    _apply_mmwave_hold_from_body(body)
    _clear_health_cuts()
    if _kit:
        _kit.note_heartbeat(True)

    if mark_boot_ok:
        try:
            mark_boot_ok(config)
        except Exception:
            pass

    needs_ota = False
    if has_ota_update_from_body:
        try:
            needs_ota = bool(has_ota_update_from_body(body))
        except Exception:
            needs_ota = False
    if needs_ota:
        log("OTA update_required — stream")
    _run_stream_ota("heartbeat")

    mapping_device_id = getattr(

        config, "PORT_MAPPING_DEVICE_ID", "TISLY-BOX-001"

    )

    if mapping_device_id:

        mapping_payload = {

            "deviceId": mapping_device_id,

            "relayStates": dict(ch_states),

            "inputStates": dict(input_states),

            "debounceMs": int(

                getattr(config, "DI_DEBOUNCE_MS", 50)

            ),

        }

        _, mapping_status = http_post(

            "/api/device/ports/telemetry", mapping_payload

        )

        if mapping_status != 200:

            log_error(

                "port telemetry HTTP {}".format(mapping_status)

            )

    return True





def _apply_mmwave_hold_from_body(body):
    """心拍の滞留秒だけを取る。点灯設定は触らない。"""
    if _security is None or not body:
        return
    try:
        data = json.loads(body)
    except Exception:
        return
    hold = data.get("mmwaveHoldSeconds")
    if hold is None:
        hold = data.get("mmwaveDwellSec")
    if hold is None:
        return
    try:
        _security.set_mmwave_hold_sec(hold)
    except Exception:
        pass


def poll_security_rules():
    """VPS から最新防犯ルール JSON を取得。"""
    global _security
    if _security is None:
        return
    site_id = getattr(config, "SITE_ID", "HOME-JP-ITABASHI-LIVE")
    path = (
        "/api/home/v1/security-rules/firmware?siteId="
        + site_id
    )
    body, status = http_get(path)
    if status != 200:
        if status == 403:
            log_error(
                "security rules AUTH 403 — token mismatch"
            )
        return
    try:
        data = json.loads(body)
        rules = data.get("rules")
        if rules:
            _security.apply_rules(rules)
    except Exception as e:
        log_error("security rules parse: {}".format(e))


def poll_command():

    path = "/api/remote-test/command"

    body, status = http_get(path)



    if status == 403:

        log_error("AUTH 403 — config.REMOTE_TEST_TOKEN を VPS .env と一致させてください")

        return None

    if status != 200:

        log_error("poll HTTP {} — {}".format(status, (body or "")[:120]))

        return None



    try:

        data = json.loads(body)

    except Exception as e:

        log_error("JSON parse: {} — {}".format(e, (body or "")[:120]))

        return None



    return data.get("command")





def poll_port_mapping_command():

    """現場テスト用RO命令を取得する。"""

    mapping_device_id = getattr(

        config, "PORT_MAPPING_DEVICE_ID", "TISLY-BOX-001"

    )

    if not mapping_device_id:

        return None

    path = (

        "/api/device/ports/command?deviceId="

        + mapping_device_id

    )

    body, status = http_get(path)

    if status != 200:

        return None

    try:

        data = json.loads(body)

        command = data.get("command")

        if not command:

            return None

        channel = int(command.get("portNumber"))

        suffix = "on" if command.get("on") else "off"

        return "ch{}_{}".format(channel, suffix)

    except Exception as e:

        log_error("port command parse: {}".format(e))

        return None


def _parse_channel_command(cmd):

    """ch{N}_on / ch{N}_off / ch{N}_pulse_{ms} を分解。

    戻り値: (channel, on, pulse_ms|None) または None。
    """

    if not cmd or not cmd.startswith("ch"):

        return None



    rest = cmd[2:]

    pulse_ms = None

    if "_pulse_" in rest:

        parts = rest.split("_pulse_", 1)

        if len(parts) != 2:

            return None

        try:

            channel = int(parts[0])

            pulse_ms = int(parts[1])

        except ValueError:

            return None

        if channel not in CH_PINS:

            return None

        if pulse_ms < 50:

            pulse_ms = 50

        # CH1 電気錠はワンショット 5 秒まで。
        # DO2/DO3 防犯ライトは点灯維持スライダー（最大 300 秒）。
        pulse_cap = 5000 if channel == 1 else 300000

        if pulse_ms > pulse_cap:

            pulse_ms = pulse_cap

        return channel, True, pulse_ms



    if rest.endswith("_on"):

        suffix = "_on"

        on = True

    elif rest.endswith("_off"):

        suffix = "_off"

        on = False

    else:

        return None



    ch_str = rest[: -len(suffix)]

    try:

        channel = int(ch_str)

    except ValueError:

        return None



    if channel not in CH_PINS:

        return None



    return channel, on, None





async def exec_command(cmd):
    """VPS 命令を実行する。
    手動ライトは時間帯を無視する。
    擬似発報は維持時間後に消灯する。
    """
    if _security and cmd in SECURITY_LIGHT_COMMANDS:
        log("manual light bypass schedule: {}".format(cmd))
        handled = await _security.execute_manual_command(cmd)
        if handled:
            try:
                send_heartbeat()
            except Exception as e:
                log_error("heartbeat exception: {}".format(e))
            return

    if _security and is_vps_sensor_command(cmd):
        log("VPS sensor-linked light: {}".format(cmd))
        handled = await _security.execute_vps_sensor_command(cmd)
        if handled:
            try:
                send_heartbeat()
            except Exception as e:
                log_error("heartbeat exception: {}".format(e))
            return

    parsed = _parse_channel_command(cmd)
    if parsed:
        channel, on, pulse_ms = parsed
        gpio = config.CH_GPIO[channel]
        log("command received: {}".format(cmd))
        if pulse_ms is not None:
            # ワンショット: ON → sleep → OFF
            set_ch_output(channel, True)
            log("CH{} PULSE ON {}ms gpio={}".format(
                channel, pulse_ms, gpio
            ))
            await asyncio.sleep_ms(pulse_ms)
            set_ch_output(channel, False)
            log("CH{} PULSE OFF gpio={}".format(channel, gpio))
        else:
            set_ch_output(channel, on)
            log(
                "CH{} {} gpio={}".format(
                    channel, "ON" if on else "OFF", gpio
                )
            )
        try:
            send_heartbeat()
        except Exception as e:
            log_error("heartbeat exception: {}".format(e))
        return

    if cmd:
        log_error("unknown command: {}".format(cmd))


_link_kind = None


def _arm_usb():
    """USB が無いときはログを捨て、起動を止めない。"""
    try:
        import tisly_usb_safe
    except ImportError:
        try:
            from lib import tisly_usb_safe
        except Exception:
            return
    try:
        tisly_usb_safe.arm()
    except Exception:
        pass


def _paint(kind):
    """赤=未接続、青点滅=疎通待ち、緑点滅=心拍 OK。"""
    global _link_kind
    if _kit:
        return
    try:
        import tisly_rgb
    except ImportError:
        try:
            from lib import tisly_rgb
        except Exception:
            return
    try:
        if _link_kind is None:
            tisly_rgb.init_rgb(
                pin_no=getattr(config, "RGB_LED_PIN", 2),
                count=getattr(config, "RGB_LED_COUNT", 1),
            )
        if kind != _link_kind:
            tisly_rgb.set_status(kind)
            _link_kind = kind
        tisly_rgb.tick()
    except Exception:
        pass


async def _fed_sleep(seconds):
    """待ちを 0.4 秒に割り、正常時は WDT 8 秒を越えない。"""
    left_ms = int(float(seconds) * 1000)
    if left_ms < 0:
        left_ms = 0
    while left_ms > 0:
        _kick_wdt()
        step = 400 if left_ms > 400 else left_ms
        await asyncio.sleep(step / 1000)
        left_ms -= step
    _kick_wdt()


async def async_main():

    global _security, _wdt

    _boot_do_off()
    _arm_usb()
    _paint("red")
    wdt_ms = int(getattr(config, "WDT_TIMEOUT_MS", 8000))
    _wdt = init_watchdog(wdt_ms)
    arm_socket_timeout(1)
    _kick_wdt()
    log("WDT armed {}ms".format(wdt_ms if _wdt is not None else 0))

    log(
        "device: {}  fw: {}  logic: {}".format(
            config.DEVICE_ID,
            config.FIRMWARE_VERSION,
            _itabashi_logic_version(),
        )
    )
    global _kit
    if get_kitting_runner:
        try:
            _kit = get_kitting_runner(config=config, http_get=http_get)
            _kit.run_config()
            log("kitting RGB status={}".format(_kit.status))
        except Exception as kit_exc:
            _kit = None
            log_error("kitting init: {}".format(kit_exc))

    for ch in sorted(CH_PINS.keys()):

        CH_PINS[ch].value(_relay_gpio_level(ch, False))

        ch_states[str(ch)] = "off"

        log("CH{} GPIO{} → OFF".format(ch, config.CH_GPIO[ch]))

    for ch, gpio in ((2, 18), (3, 19)):
        actual = config.CH_GPIO.get(ch)
        if actual == gpio:
            log("itabashi light bind CH{} → GPIO{} OK".format(ch, gpio))
        else:
            log_error(
                "itabashi light bind CH{} expected GPIO{} got {}".format(
                    ch, gpio, actual
                )
            )



    for di in sorted(DI_PINS.keys()):

        input_states[str(di)] = logical_di_state(di)

        log("DI{} GPIO{} → {}".format(di, config.DI_GPIO[di], input_states[str(di)].upper()))

    _paint("blue")

    try:
        ifconfig = init_ethernet()
    except Exception as eth_exc:
        ifconfig = None
        log_error("ethernet: {}".format(eth_exc))
    _paint("blue" if get_ip() else "red")

    if _kit:
        try:
            _kit.http_get = http_get
            _kit.run_lan(bool(get_ip()))
            if get_ip():
                _kit.run_ota()
        except Exception as kit_exc:
            log_error("kitting lan: {}".format(kit_exc))

    _run_stream_ota("boot")

    ip = get_ip()

    if ip:

        log("IP address: {}".format(ip))

        if ifconfig:

            log("  netmask: {}  gw: {}  dns: {}".format(ifconfig[1], ifconfig[2], ifconfig[3]))

    else:

        log_error("Ethernet 未接続 — PoE/LAN ケーブル・lib/・DHCP を確認")



    if not config.REMOTE_TEST_TOKEN:

        log_error("REMOTE_TEST_TOKEN が空です — config.py を編集してください")

        return

    _security = SecurityLightController(

        set_ch_output,

        send_heartbeat,

    )

    def _read_di_for_confirm(di):

        return logical_di_state(di)

    _security.set_di_reader(_read_di_for_confirm)

    log("security light DO2/DO3 enabled (JST UTC+9, DI rising)")
    _sync_itabashi_clock()

    rules_sync_every = int(
        getattr(config, "SECURITY_RULES_SYNC_EVERY", 10)
    )
    poll_counter = 0

    poll_security_rules()

    poll_interval_sec = int(config.POLL_INTERVAL_SEC)

    heartbeat_interval_sec = int(getattr(config, "HEARTBEAT_INTERVAL_SEC", 300))

    if heartbeat_interval_sec < poll_interval_sec:

        log_error(

            "HEARTBEAT_INTERVAL_SEC={} < POLL_INTERVAL_SEC={} — clamping heartbeat".format(

                heartbeat_interval_sec, poll_interval_sec

            )

        )

        heartbeat_interval_sec = poll_interval_sec

    heartbeat_interval_ms = heartbeat_interval_sec * 1000



    log(

        "polling start (poll {} sec / heartbeat {} sec)".format(

            poll_interval_sec, heartbeat_interval_sec

        )

    )

    print("")



    # 電源投入・再接続直後: 5分待機の前に 0 秒で即時 heartbeat

    log("boot heartbeat (0 sec) — before poll loop")

    try:

        hb_ok = bool(send_heartbeat())

    except Exception as e:

        hb_ok = False

        log_error("boot heartbeat exception: {}".format(e))

    _paint("green" if hb_ok else ("blue" if get_ip() else "red"))

    next_heartbeat_ms = time.ticks_add(

        time.ticks_ms(), heartbeat_interval_ms

    )



    while True:
        _kick_wdt()
        if _kit:
            _kit.tick()
        try:
            from toyoshima_security import tick_board_fan_control
            tick_board_fan_control(
                set_ch_output, available_chs=list(CH_PINS.keys())
            )
        except Exception:
            pass

        poll_counter += 1
        if poll_counter >= rules_sync_every:
            poll_counter = 0
            poll_security_rules()

        cmd = poll_command()

        if cmd:

            await exec_command(cmd)

        mapping_cmd = poll_port_mapping_command()

        if mapping_cmd:

            await exec_command(mapping_cmd)



        changed, edges = poll_inputs()

        if edges:

            handle_security_di_edges(edges)

        _flush_chatter_protect()

        if changed:

            try:

                send_heartbeat()

            except Exception as e:

                log_error("heartbeat exception: {}".format(e))



        now = time.ticks_ms()

        if time.ticks_diff(now, next_heartbeat_ms) >= 0:

            # 5分周期: 失敗しても次周期まで待つ

            hb_ok = False

            try:

                hb_ok = bool(send_heartbeat())

            except Exception as e:

                log_error("heartbeat exception: {}".format(e))

            _paint("green" if hb_ok else ("blue" if get_ip() else "red"))

            if hb_ok:

                next_heartbeat_ms = time.ticks_add(now, heartbeat_interval_ms)

            else:

                next_heartbeat_ms = time.ticks_add(now, 5000)

        try:
            import matrix_lidar
            matrix_lidar.poll_and_post(http_post, config)
        except Exception as e:
            log_error("matrix lidar: {}".format(e))

        try:
            import mmwave_gpio44
            dwell_sec = 5
            if _security is not None:
                dwell_sec = _security.mmwave_dwell_sec()

            def _arm_mmwave():
                if _security is not None:
                    _security.arm_mmwave_dwell_lights()

            mmwave_gpio44.poll(
                http_post,
                _kick_wdt,
                _arm_mmwave,
                dwell_sec,
                config,
            )
        except Exception as e:
            log_error("mmwave gpio44: {}".format(e))

        if not _kit:
            _paint(_link_kind or "red")

        await _fed_sleep(poll_interval_sec)


def _load_do_guard():
    """共通の通電ガード。無くても起動は続ける。"""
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
_do_guard = _do_mod.DoGuard("itabashi") if _do_mod else None
try:
    _boot_ms = time.ticks_ms()
except Exception:
    _boot_ms = 0
_reset_reason = "UNKNOWN"
if _do_mod:
    try:
        _reset_reason = _do_mod.read_reset_reason()
    except Exception:
        _reset_reason = "UNKNOWN"
_cutting = False


def _boot_do_off():
    """ネットワークより前に全DOを切る。"""
    if _do_mod:
        try:
            _do_mod.boot_all_do_off(
                getattr(config, "CH_GPIO", None),
                off_level=lambda ch: _relay_gpio_level(ch, False),
            )
        except Exception:
            pass
    for ch in list(CH_PINS.keys()):
        try:
            CH_PINS[ch].value(_relay_gpio_level(ch, False))
            ch_states[str(ch)] = "off"
            if _do_guard:
                _do_guard.note(ch, False, time.ticks_ms())
        except Exception:
            pass


def _note_do(channel, on):
    if not _do_guard:
        return
    try:
        _do_guard.note(channel, bool(on), time.ticks_ms())
    except Exception:
        pass


def _lock_channel_on():
    return bool(_do_guard and _do_guard.channel_on(1))


def _relay_timeout():
    """電気錠がONのあいだは通信待ちを1秒にする。"""
    if _lock_channel_on():
        return 1
    return 4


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


def _health_fields():
    if not _do_mod:
        return {}
    try:
        cuts = _do_guard.pending_cuts() if _do_guard else None
        return _do_mod.health_payload(_boot_ms, _reset_reason, cuts)
    except Exception:
        return {}


def _clear_health_cuts():
    if not _do_guard:
        return
    try:
        _do_guard.clear_pending()
    except Exception:
        pass


def run():

    asyncio.run(async_main())


run()


