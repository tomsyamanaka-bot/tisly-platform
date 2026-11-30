"""
ウォッシュメイト龍ヶ崎店の起動ループ。
入力は通知だけ。回転灯とベルは
遠隔コマンドの秒数だけ動かす。
"""

import time

try:
    import urequests
except ImportError:
    urequests = None

try:
    import config as cfg
except ImportError:
    import config_ryugasaki as cfg

import ryugasaki_security as logic

try:
    from machine import Pin
except ImportError:
    Pin = None

_wdt_ref = None
_event_queue = []
_net_ok = False
_scan_ref = None


def _kick():
    """通信待ちの途中でもウォッチドッグとリレーを進める。"""
    try:
        logic.kick_watchdog(_wdt_ref)
    except Exception:
        pass
    scan = _scan_ref
    if scan is None:
        return
    try:
        scan()
    except Exception:
        pass


def open_pin(gpio, mode):
    """不正な GPIO でも起動を止めず、その端子だけ飛ばす。"""
    if Pin is None:
        return None
    try:
        number = int(gpio)
    except Exception:
        print("[ryugasaki] gpio", gpio)
        return None
    if number < 0 or number > 47:
        print("[ryugasaki] gpio out of range", number)
        return None
    try:
        if mode == "out":
            pin = Pin(number, Pin.OUT)
            pin.value(0)
            return pin
        # オープンは High、ショートは Low
        pull = Pin.PULL_UP
        if not bool(getattr(cfg, "DI_ACTIVE_LOW", True)):
            pull = Pin.PULL_DOWN
        pin = Pin(number, Pin.IN, pull)
        try:
            pin.init(Pin.IN, pull)
        except Exception:
            pass
        return pin
    except Exception as exc:
        print("[ryugasaki] pin", number, exc)
        return None


def init_output_pins():
    """RO1 と RO2 を消灯で初期化する。"""
    pins = {}
    for ch, gpio in cfg.CH_GPIO.items():
        if ch not in (1, 2):
            continue
        pin = open_pin(gpio, "out")
        if pin is not None:
            pins[ch] = pin
    return pins


def init_input_pins():
    """DI1〜DI3。アクティブLowならプルアップ。"""
    pins = {}
    for ch in (1, 2, 3):
        pin = open_pin(cfg.DI_GPIO[ch], "in")
        if pin is not None:
            pins[ch] = pin
    return pins


def read_levels(pins):
    """アクティブ Low の接点を真偽にする。"""
    levels = {}
    for ch, pin in pins.items():
        low = pin.value() == 0
        levels[ch] = low if cfg.DI_ACTIVE_LOW else (not low)
    return levels


def _load_do_guard():
    """通電ガード。無くても回転灯のループは続ける。"""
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
_do_guard = _do_mod.DoGuard("ryugasaki") if _do_mod else None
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


def _boot_do_off():
    """ネットワークより前に全DOを切る。"""
    if not _do_mod:
        return
    try:
        _do_mod.boot_all_do_off(getattr(cfg, "CH_GPIO", None))
    except Exception:
        pass


def write_outputs(pins, outputs):
    """HIGH でコイル ON。上限を超えたら切る。"""
    try:
        now = time.ticks_ms()
    except Exception:
        now = 0
    for ch, pin in pins.items():
        desired = bool(outputs.get(ch))
        if _do_guard:
            try:
                before = len(_do_guard.pending)
                if not _do_guard.allow(ch, desired, now):
                    if desired and len(_do_guard.pending) > before:
                        print("[ryugasaki] DO", ch, "limit")
                    desired = False
            except Exception:
                pass
        pin.value(1 if desired else 0)


def http_json(method, path, payload=None):
    """VPS へ JSON を送り、応答を辞書で返す。"""
    if urequests is None:
        return None
    url = "{}{}".format(cfg.API_BASE, path)
    headers = {
        "Content-Type": "application/json",
        "X-Remote-Test-Token": cfg.REMOTE_TEST_TOKEN,
    }
    res = None
    _kick()
    try:
        import socket

        socket.setdefaulttimeout(3)
    except Exception:
        pass
    try:
        if method == "GET":
            try:
                res = urequests.get(url, headers=headers, timeout=3)
            except TypeError:
                res = urequests.get(url, headers=headers)
        else:
            try:
                res = urequests.post(
                    url, json=payload, headers=headers, timeout=3
                )
            except TypeError:
                res = urequests.post(url, json=payload, headers=headers)
        if res.status_code >= 400:
            return None
        try:
            return res.json()
        except Exception:
            return {"ok": True}
    except Exception as exc:
        print("[ryugasaki] http", exc)
        return None
    finally:
        _kick()
        if res is not None:
            try:
                res.close()
            except Exception:
                pass


def apply_cloud(ctrl, body, now_ms):
    """設定秒と命令を、届いた JSON から反映する。"""
    if not isinstance(body, dict):
        return
    settings = body.get("settings")
    if isinstance(settings, dict):
        ctrl.update_timing(
            settings.get("di3ConfirmMs"),
            settings.get("do1DurationSec"),
            settings.get("do2DurationSec"),
        )
    command = body.get("command")
    if command:
        ctrl.apply_remote_command(
            command,
            body.get("channels"),
            body.get("durationSec"),
            now_ms,
        )


_link_online = None


def _arm_usb():
    """USB 初期化後に、ホストが無いときだけログを捨てる。"""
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


def paint_link(kind):
    """赤=未接続、青点滅=疎通待ち、緑点滅=心拍 OK。"""
    global _link_online
    if _link_online == kind:
        return
    _link_online = kind
    try:
        import tisly_rgb

        tisly_rgb.init_rgb(pin_no=cfg.RGB_LED_PIN, count=cfg.RGB_LED_COUNT)
        tisly_rgb.set_status(kind)
    except Exception:
        pass


def show_boot_led():
    """設定を読むまでは赤。読んだあとの待ちは青。"""
    paint_link("red")


def set_link_led(online):
    """心拍 OK は緑。IP がある待ちは青。回線なしは赤。"""
    if online:
        paint_link("ok")
    elif _net_ok:
        paint_link("boot")
    else:
        paint_link("red")


def init_network(wdt):
    """DHCP を 10 秒試し、失敗したら予備 IP へ戻す。"""
    static = (
        cfg.STATIC_IP,
        cfg.STATIC_MASK,
        cfg.STATIC_GATEWAY,
        cfg.STATIC_DNS,
    )
    timeout = 10
    try:
        from ethernet_init import ethernet_init

        info = ethernet_init(
            static=static,
            kick=_kick,
            timeout_sec=timeout,
            wait_for_ip=True,
        )
        print("[ryugasaki] network", info)
        return info
    except Exception as exc:
        print("[ryugasaki] ethernet", exc)
        return None


def post_heartbeat(ctrl, outputs, wdt):
    """心拍を1回送る。失敗しても例外は外へ出さない。"""
    now = time.ticks_ms()
    logic.kick_watchdog(wdt)
    try:
        extra = {}
        if _do_mod:
            try:
                cuts = _do_guard.pending_cuts() if _do_guard else None
                extra = _do_mod.health_payload(
                    _boot_ms, _reset_reason, cuts
                )
            except Exception:
                extra = {}
        payload = logic.build_heartbeat_payload(extra)
        body = http_json(
            "POST", "/api/home/v1/ryugasaki/heartbeat", payload
        )
    except Exception as exc:
        print("[ryugasaki] heartbeat", exc)
        set_link_led(False)
        return False
    if not isinstance(body, dict):
        set_link_led(False)
        return False
    set_link_led(True)
    if _do_guard:
        try:
            _do_guard.clear_pending()
        except Exception:
            pass
    apply_cloud(ctrl, body, now)
    write_outputs(outputs, ctrl.outputs)
    offer_ota(body)
    return True


def ota_http_get(path):
    """OTA 用の GET。本文と番号を返す。"""
    if urequests is None:
        return None, 0
    url = "{}{}".format(cfg.API_BASE, path)
    headers = {"X-Remote-Test-Token": cfg.REMOTE_TEST_TOKEN}
    res = None
    _kick()
    try:
        import socket

        socket.setdefaulttimeout(4)
    except Exception:
        pass
    try:
        try:
            res = urequests.get(url, headers=headers, timeout=4)
        except TypeError:
            res = urequests.get(url, headers=headers)
        return res.text, res.status_code
    except Exception as exc:
        print("[ryugasaki] ota http", exc)
        return None, 0
    finally:
        _kick()
        if res is not None:
            try:
                res.close()
            except Exception:
                pass


def offer_ota(body):
    """予約があるときだけ受け取る。強制はしない。"""
    if not isinstance(body, dict):
        return
    try:
        from tisly_ota import has_ota_update_from_body, maybe_update
    except ImportError:
        try:
            from lib.tisly_ota import (
                has_ota_update_from_body,
                maybe_update,
            )
        except ImportError:
            return
    try:
        import json

        raw = json.dumps(body)
    except Exception:
        return
    if not has_ota_update_from_body(raw):
        return
    try:
        maybe_update(
            ota_http_get,
            config=cfg,
            kick_wdt=_kick,
            reported_version=logic.FIRMWARE_LOGIC_VERSION,
        )
    except Exception as exc:
        print("[ryugasaki] ota", exc)


def wait_heartbeat_retry(wdt):
    """10秒待って再送する。WDT は1秒ごとに蹴る。"""
    left = 10
    while left > 0:
        logic.kick_watchdog(wdt)
        time.sleep(1)
        left -= 1


def heartbeat_with_retry(ctrl, outputs, wdt):
    """失敗したら10秒後に再試行し、ループ自体は止めない。"""
    attempt = 0
    while attempt < 3:
        attempt += 1
        if post_heartbeat(ctrl, outputs, wdt):
            return True
        if attempt < 3:
            print("[ryugasaki] heartbeat retry in 10s")
            wait_heartbeat_retry(wdt)
    return False


def _hold(wdt):
    """例外後も再起動せず、1秒ごとに監視タイマーだけを蹴る。"""
    while True:
        try:
            logic.kick_watchdog(wdt)
        except Exception:
            pass
        time.sleep(1)


def _flush_chatter_protect(ctrl):
    """退避の開始と復帰だけを社内向けに送る。"""
    guard = getattr(ctrl, "chatter", None)
    if guard is None:
        return
    try:
        events = guard.take_events()
    except Exception:
        return
    if not events:
        return
    failed = []
    names = getattr(ctrl, "inputs", {})
    for event in events:
        try:
            di = int(event.get("di") or 0)
        except Exception:
            di = 0
        try:
            sensor = logic.DI_NAMES.get(di, "DI{}".format(di))
        except Exception:
            sensor = "DI{}".format(di)
        try:
            import json
            body = json.dumps({
                "siteId": cfg.SITE_ID,
                "deviceId": cfg.DEVICE_ID,
                "di": di,
                "sensorName": sensor,
                "phase": event.get("phase") or "",
                "reason": event.get("reason") or "",
            })
        except Exception:
            body = "{}"
        if urequests is None:
            failed.append(event)
            continue
        url = "{}{}".format(cfg.API_BASE, "/api/home/v1/chatter-protect")
        headers = {
            "Content-Type": "application/json",
            "X-Remote-Test-Token": cfg.REMOTE_TEST_TOKEN,
        }
        res = None
        _kick()
        try:
            import socket
            socket.setdefaulttimeout(3)
        except Exception:
            pass
        try:
            try:
                res = urequests.post(url, data=body, headers=headers, timeout=3)
            except TypeError:
                res = urequests.post(url, data=body, headers=headers)
            if res.status_code >= 400:
                failed.append(event)
        except Exception as exc:
            print("[ryugasaki] chatter", exc)
            failed.append(event)
        finally:
            _kick()
            if res is not None:
                try:
                    res.close()
                except Exception:
                    pass
    if failed:
        try:
            guard.restore_events(failed)
        except Exception:
            pass


def enqueue_events(events):
    """変化を捨てず、送信できるまで残す。"""
    for event in events:
        print(
            "[ryugasaki] di",
            event.get("di"),
            "active",
            event.get("active"),
        )
        _event_queue.append(event)
    if len(_event_queue) > 16:
        del _event_queue[:-16]


def post_di_event(event):
    """DI 変化を ASCII で1回送る。解析失敗でも 2xx は成功。"""
    try:
        di = int(event.get("di") or 0)
    except Exception:
        di = 0
    active = 1 if event.get("active") else 0
    body = (
        '{"di":%d,"active":%d,"tenantId":"%s",'
        '"siteId":"%s","deviceId":"%s","source":"di_edge"}'
        % (di, active, cfg.TENANT_ID, cfg.SITE_ID, cfg.DEVICE_ID)
    )
    if urequests is None:
        return None
    url = "{}{}".format(cfg.API_BASE, "/api/home/v1/ryugasaki/event")
    headers = {
        "Content-Type": "application/json",
        "X-Remote-Test-Token": cfg.REMOTE_TEST_TOKEN,
    }
    res = None
    _kick()
    try:
        import socket

        socket.setdefaulttimeout(3)
    except Exception:
        pass
    try:
        try:
            res = urequests.post(
                url, data=body, headers=headers, timeout=3
            )
        except TypeError:
            res = urequests.post(url, data=body, headers=headers)
        if res.status_code >= 400:
            return None
        return {"ok": True}
    except Exception as exc:
        print("[ryugasaki] event http", exc)
        return None
    finally:
        _kick()
        if res is not None:
            try:
                res.close()
            except Exception:
                pass


def flush_one_event():
    """先頭の DI 変化をすぐ POST する。失敗は残す。"""
    if not _event_queue:
        return
    posted = post_di_event(_event_queue[0])
    if posted is None:
        set_link_led(False)
        print("[ryugasaki] event retry")
        return
    _event_queue.pop(0)


def confirm_input_events(ctrl, inputs, now):
    """変化を 50ms 見てから、命令取得より先に確定する。"""
    events = ctrl.poll_inputs(read_levels(inputs), now)
    if events:
        return events
    levels = read_levels(inputs)
    pending = False
    for ch in (1, 2, 3):
        if ch not in levels:
            continue
        if bool(levels[ch]) != bool(ctrl.inputs.get(ch, False)):
            pending = True
    if not pending:
        try:
            now = time.ticks_ms()
        except Exception:
            now = 0
        return ctrl.poll_inputs(read_levels(inputs), now)
    left = 50
    while left > 0:
        _kick()
        try:
            time.sleep_ms(10)
        except Exception:
            break
        left -= 10
    try:
        now = time.ticks_ms()
    except Exception:
        now = 0
    return ctrl.poll_inputs(read_levels(inputs), now)


def _service_once(ctrl, inputs, outputs, wdt, next_cmd, next_hb):
    """1周分。通信失敗は赤、成功は緑にする。"""
    now = time.ticks_ms()
    logic.kick_watchdog(wdt)
    if inputs:
        try:
            events = confirm_input_events(ctrl, inputs, now)
        except Exception as exc:
            print("[ryugasaki] di", exc)
            events = []
        if events:
            enqueue_events(events)
        _flush_chatter_protect(ctrl)
        try:
            flush_one_event()
        except Exception as exc:
            print("[ryugasaki] event", exc)
            set_link_led(False)
    ctrl.tick_outputs(now)
    write_outputs(outputs, ctrl.outputs)
    if time.ticks_diff(now, next_cmd) >= 0:
        body = http_json("GET", "/api/home/v1/ryugasaki/command")
        if body is None:
            set_link_led(False)
        else:
            apply_cloud(ctrl, body, now)
            write_outputs(outputs, ctrl.outputs)
        next_cmd = time.ticks_add(now, cfg.COMMAND_POLL_MS)
    if time.ticks_diff(now, next_hb) >= 0:
        ok = False
        try:
            ok = bool(post_heartbeat(ctrl, outputs, wdt))
        except Exception as exc:
            print("[ryugasaki] heartbeat", exc)
            set_link_led(False)
            ok = False
        if ok:
            next_hb = time.ticks_add(
                time.ticks_ms(), cfg.HEARTBEAT_INTERVAL_SEC * 1000
            )
        else:
            next_hb = time.ticks_add(now, 5000)
    try:
        import tisly_rgb

        tisly_rgb.tick(now)
    except Exception:
        pass
    time.sleep_ms(20)
    return next_cmd, next_hb


def _run():
    """入力監視、命令取得、心拍を繰り返す。"""
    global _wdt_ref, _net_ok
    _arm_usb()
    _boot_do_off()
    show_boot_led()
    outputs = init_output_pins()
    inputs = init_input_pins()
    ctrl = logic.RyugasakiController(cfg.DI_DEBOUNCE_MS)
    paint_link("boot")
    wdt = logic.init_watchdog(cfg.WDT_TIMEOUT_MS)
    _wdt_ref = wdt

    def scan():
        try:
            moment = time.ticks_ms()
        except Exception:
            moment = 0
        if inputs:
            try:
                events = ctrl.poll_inputs(read_levels(inputs), moment)
                if events:
                    enqueue_events(events)
            except Exception:
                pass
        try:
            ctrl.tick_outputs(moment)
            write_outputs(outputs, ctrl.outputs)
        except Exception:
            pass

    global _scan_ref
    _scan_ref = scan
    now = time.ticks_ms()
    if inputs:
        ctrl.seed_inputs(read_levels(inputs), now)
    scan()
    info = None
    try:
        info = init_network(wdt)
    except Exception as exc:
        print("[ryugasaki] ethernet", exc)
        info = None
    _net_ok = bool(info)
    set_link_led(False)
    try:
        now = time.ticks_ms()
    except Exception:
        now = 0
    next_cmd = now
    next_hb = now
    while True:
        try:
            next_cmd, next_hb = _service_once(
                ctrl, inputs, outputs, wdt, next_cmd, next_hb
            )
        except Exception as exc:
            print("[ryugasaki] loop", exc)
            set_link_led(False)
            try:
                time.sleep_ms(20)
            except Exception:
                pass


def main():
    """起動失敗でも再起動せず、10秒後に初期化からやり直す。"""
    while True:
        try:
            _run()
        except Exception as exc:
            print("[ryugasaki] boot guard", exc)
            set_link_led(False)
            try:
                time.sleep_ms(200)
            except Exception:
                pass


if __name__ == "__main__":
    main()
