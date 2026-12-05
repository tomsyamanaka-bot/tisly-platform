"""豊島邸 B接点と板橋 A接点。ChatterGuard は検知だけを見る。"""

import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "firmware"))

import security_light as sl
import toyoshima_security as ts
from lib.tisly_chatter_guard import (
    BOOT_MASK_MS,
    STUCK_MS,
    ChatterGuard,
    is_triggered,
)

DEBOUNCE_MS = 100


def _settled_guard():
    """起動15秒のマスクを過ぎた状態で、接点の判定を見る。"""
    return ChatterGuard(boot_ms=-(BOOT_MASK_MS + 1))


def _swallow_task(coro):
    close = getattr(coro, "close", None)
    if close:
        try:
            close()
        except Exception:
            pass
    return MagicMock()


def _night_toyoshima(events, outputs, mode="2STEP"):
    def set_ch(ch, on):
        outputs[ch] = on

    def send_event(building, di, message):
        events.append((building, di, message))
        return True

    ctrl = ts.ToyoshimaMainHouseController(set_ch, send_event)
    ctrl.apply_rules(
        {
            "force_relay_test": False,
            "security_mode": mode,
            "guardMode": "scheduled",
            "light_start": "16:11",
            "light_end": "06:45",
            "jstMinutes": 17 * 60 + 27,
        }
    )
    ctrl._ntp_utc_ready = False
    return ctrl


def _night_itabashi(outputs):
    def set_ch(ch, on):
        outputs[ch] = bool(on)

    ctrl = sl.SecurityLightController(set_ch, lambda: None)
    ctrl.apply_rules(
        {
            "version": 1,
            "guardMode": "night_only",
            "light_start": "18:00",
            "light_end": "06:00",
            "jstMinutes": 22 * 60,
            "di1LightMode": "steady",
            "lighting_duration_sec": 45,
        }
    )
    return ctrl


def test_toyoshima_nc_idle_led_on_does_not_stick():
    """LED点灯のまま15秒を超えても、張り付きに入らない。"""
    assert is_triggered(True, "NC") is False
    assert ts.di_is_triggered(True, 1) is False
    assert ts.di_is_triggered(True, 2) is False
    guard = _settled_guard()
    for di in (1, 2):
        guard.note_level(di, 0, is_triggered(True, "NC"))
        guard.note_level(di, STUCK_MS, is_triggered(True, "NC"))
        guard.note_level(di, STUCK_MS + 5000, is_triggered(True, "NC"))
        assert guard.relays_paused(di) is False
    states = {"1": "off", "2": "off"}

    def active(di):
        return ts.di_is_triggered(True, di)

    assert ts.release_boot_latch(states, active) == []
    assert states["1"] == "off"


def test_toyoshima_nc_beam_break_fires_event_and_night_lights():
    """消灯が100ms以上なら /event と夜間の DO2/DO3。"""
    assert ts.DI_DEBOUNCE_MS >= DEBOUNCE_MS
    assert is_triggered(False, "NC") is True
    assert 99 < DEBOUNCE_MS
    events = []
    outputs = {}
    ctrl = _night_toyoshima(events, outputs, "2STEP")
    with patch.object(ts.asyncio, "create_task", _swallow_task):
        ctrl.on_di_edge(1, "off", "on")
        ctrl.on_di_edge(2, "off", "on")
    assert ("main", 1, "外側・遠センサー検知") in events
    assert ("main", 2, "建物側・近センサー検知") in events
    assert outputs.get(2) is True
    assert outputs.get(3) is True


def test_toyoshima_nc_led_off_15s_sticks_then_led_on_clears():
    """消灯が15秒で張り付き、点灯へ戻るとすぐ解ける。"""
    guard = _settled_guard()
    blocked = is_triggered(False, "NC")
    guard.note_level(1, 0, blocked)
    guard.note_level(1, STUCK_MS - 1, blocked)
    assert guard.relays_paused(1) is False
    guard.note_level(1, STUCK_MS, blocked)
    assert guard.relays_paused(1) is True
    assert guard.take_events()[0]["reason"] == "stuck"
    idle = is_triggered(True, "NC")
    guard.note_level(1, STUCK_MS + 20, idle)
    assert guard.relays_paused(1) is False
    cleared = guard.take_events()
    assert cleared[0]["phase"] == "clear"
    assert cleared[0]["reason"] == "stuck"


def test_itabashi_no_led_off_is_idle_and_led_on_detects():
    """板橋は消灯が待機、点灯が検知。豊島邸の反転は入れない。"""
    assert is_triggered(False, "NO") is False
    assert is_triggered(True, "NO") is True
    assert is_triggered(False, None) is False
    guard = _settled_guard()
    guard.note_level(1, 0, is_triggered(False, "NO"))
    guard.note_level(1, STUCK_MS + 1000, is_triggered(False, "NO"))
    assert guard.relays_paused(1) is False
    guard.note_level(1, STUCK_MS + 2000, is_triggered(True, "NO"))
    guard.note_level(1, STUCK_MS + 2000 + STUCK_MS, is_triggered(True, "NO"))
    assert guard.relays_paused(1) is True
    outputs = {}
    ctrl = _night_itabashi(outputs)
    clock = {"now": 0}

    def ticks_ms():
        clock["now"] += 1
        return clock["now"]

    def ticks_add(a, b):
        return int(a) + int(b)

    def ticks_diff(a, b):
        return int(a) - int(b)

    with patch.object(sl.asyncio, "create_task", _swallow_task), patch.object(
        sl.time, "ticks_ms", ticks_ms, create=True
    ), patch.object(
        sl.time, "ticks_add", ticks_add, create=True
    ), patch.object(
        sl.time, "ticks_diff", ticks_diff, create=True
    ):
        ctrl.on_di_edge(1, "on", "off")
        assert outputs.get(2) is not True
        ctrl.on_di_edge(1, "off", "on")
    assert outputs.get(2) is True
    assert outputs.get(3) is True


def test_chatter_five_in_ten_minutes_holds_relays_and_keeps_event():
    """10分5回はリレーを止め、通知は残す。起動15秒は数えない。"""
    events = []
    outputs = {}
    ctrl = _night_toyoshima(events, outputs)
    ctrl.chatter = ChatterGuard(boot_ms=-(BOOT_MASK_MS + 1))
    now = 0
    for _ in range(5):
        ctrl.chatter.note_abort(2, now)
        now += 1000
    assert ctrl.chatter.relays_paused(2) is True
    with patch.object(ts.asyncio, "create_task", _swallow_task):
        ctrl.on_di_edge(2, "off", "on")
    assert events[-1][1] == 2
    assert outputs.get(2) is not True


def test_firmware_wires_contact_before_chatter():
    """実機は生LEDを正規化してから張り付きへ渡す。"""
    main = (ROOT / "firmware" / "main_toyoshima.py").read_text(encoding="utf-8")
    assert "read_logical_di" in main
    assert "di_is_triggered" in main
    config = (ROOT / "firmware" / "config_toyoshima.py").read_text(encoding="utf-8")
    assert '1: "NC"' in config
    assert '2: "NC"' in config
    itabashi = (ROOT / "firmware" / "config.py").read_text(encoding="utf-8")
    assert '1: "NO"' in itabashi
    assert '2: "NO"' in itabashi
    itabashi_main = (ROOT / "firmware" / "main.py").read_text(encoding="utf-8")
    assert "logical_di_state" in itabashi_main


if __name__ == "__main__":
    test_toyoshima_nc_idle_led_on_does_not_stick()
    test_toyoshima_nc_beam_break_fires_event_and_night_lights()
    test_toyoshima_nc_led_off_15s_sticks_then_led_on_clears()
    test_itabashi_no_led_off_is_idle_and_led_on_detects()
    test_chatter_five_in_ten_minutes_holds_relays_and_keeps_event()
    test_firmware_wires_contact_before_chatter()
    print("di contact nc tests ok")
