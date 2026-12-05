"""豊島邸と板橋自宅の B接点。ChatterGuard は検知だけを見る。"""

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


def test_unspecified_contact_defaults_to_nc_and_led_on_does_not_stick():
    """未指定は B接点。点灯のまま15秒を超えても張り付かない。"""
    assert is_triggered(True) is False
    assert is_triggered(True, None) is False
    assert is_triggered(True, "") is False
    assert is_triggered(False, None) is True
    assert is_triggered(False, "") is True
    guard = _settled_guard()
    idle = is_triggered(True, None)
    guard.note_level(1, 0, idle)
    guard.note_level(1, STUCK_MS, idle)
    guard.note_level(1, STUCK_MS + 5000, idle)
    assert guard.relays_paused(1) is False
    assert guard.take_events() == []
    boot = ChatterGuard(boot_ms=0)
    boot.note_level(1, BOOT_MASK_MS + STUCK_MS + 5000, idle)
    assert boot.relays_paused(1) is False


def test_explicit_no_stays_a_contact():
    """明示の NO は A接点。消灯が待機、点灯が検知。"""
    assert is_triggered(False, "NO") is False
    assert is_triggered(True, "NO") is True
    assert is_triggered(False, "A") is False
    assert is_triggered(True, "A接点") is True
    guard = _settled_guard()
    idle = is_triggered(False, "NO")
    guard.note_level(3, 0, idle)
    guard.note_level(3, STUCK_MS + 5000, idle)
    assert guard.relays_paused(3) is False
    active = is_triggered(True, "NO")
    guard.note_level(3, STUCK_MS + 6000, active)
    guard.note_level(3, STUCK_MS * 2 + 6000, active)
    assert guard.relays_paused(3) is True


def test_itabashi_nc_led_on_through_boot_does_not_stick():
    """TOMS001 は点灯のまま起動15秒を超えても張り付かない。"""
    assert is_triggered(True, "NC") is False
    guard = ChatterGuard(boot_ms=0)
    idle = is_triggered(True, "NC")
    for di in (1, 2):
        guard.note_level(di, 1000, idle)
        guard.note_level(di, BOOT_MASK_MS - 1, idle)
        assert guard.relays_paused(di) is False
        guard.note_level(di, BOOT_MASK_MS, idle)
        guard.note_level(di, BOOT_MASK_MS + STUCK_MS + 5000, idle)
        assert guard.relays_paused(di) is False
    assert guard.take_events() == []


def test_itabashi_nc_led_off_fires_event_and_night_lights():
    """消灯の瞬間に通知用心拍と夜間の DO2/DO3 が出る。"""
    assert is_triggered(False, "NC") is True
    notes = []
    logs = []

    def set_ch(ch, on):
        outputs[ch] = bool(on)

    outputs = {}
    ctrl = sl.SecurityLightController(set_ch, lambda: notes.append("hb"))
    ctrl.log = lambda message: logs.append(str(message))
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
        ctrl.on_di_edge(1, "off", "on")
        ctrl.on_di_edge(2, "off", "on")
    assert outputs.get(2) is True
    assert outputs.get(3) is True
    assert notes
    assert any("security event DI1" in line for line in logs)
    assert any("security event DI2" in line for line in logs)


def test_itabashi_nc_led_off_sticks_then_led_on_clears():
    """消灯が15秒で張り付き、点灯へ戻るとすぐ解ける。"""
    guard = _settled_guard()
    blocked = is_triggered(False, "NC")
    guard.note_level(1, 0, blocked)
    guard.note_level(1, STUCK_MS, blocked)
    assert guard.relays_paused(1) is True
    assert guard.take_events()[0]["reason"] == "stuck"
    guard.note_level(1, STUCK_MS + 20, is_triggered(True, "NC"))
    assert guard.relays_paused(1) is False
    assert guard.take_events()[0]["phase"] == "clear"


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
    assert '1: "NC"' in itabashi
    assert '2: "NC"' in itabashi
    itabashi_main = (ROOT / "firmware" / "main.py").read_text(encoding="utf-8")
    assert "logical_di_state" in itabashi_main
    contact = itabashi_main[
        itabashi_main.find("def _itabashi_contact") : itabashi_main.find(
            "def logical_di_state"
        )
    ]
    assert contact.find('return "NC"') < contact.find("DI_CONTACT")
    light = (ROOT / "firmware" / "security_light.py").read_text(encoding="utf-8")
    assert 'FIRMWARE_LOGIC_VERSION = "1.6.20"' in light
    guard_src = (ROOT / "firmware" / "lib" / "tisly_chatter_guard.py").read_text(
        encoding="utf-8"
    )
    assert 'def is_triggered(raw_on, contact="NC")' in guard_src
    for rel in (
        "firmware/tisly_core_main.py",
        "firmware/templates/rp2350_standard_main.py",
    ):
        text = (ROOT / rel).read_text(encoding="utf-8")
        assert 'def is_triggered(raw_on, contact="NC")' in text
    tail = contact[contact.rfind("return") :]
    assert 'return "NC"' in tail
    assert "return raw" in contact
    toyoshima = (ROOT / "firmware" / "toyoshima_security.py").read_text(
        encoding="utf-8"
    )
    assert "TOYOSHIMA_NC_CHANNELS = (1, 2)" in toyoshima
    assert 'kind = "NC"' in toyoshima
    assert "1.6." not in toyoshima.split("FIRMWARE_LOGIC_VERSION", 1)[-1][:24]


if __name__ == "__main__":
    test_toyoshima_nc_idle_led_on_does_not_stick()
    test_toyoshima_nc_beam_break_fires_event_and_night_lights()
    test_toyoshima_nc_led_off_15s_sticks_then_led_on_clears()
    test_unspecified_contact_defaults_to_nc_and_led_on_does_not_stick()
    test_explicit_no_stays_a_contact()
    test_itabashi_nc_led_on_through_boot_does_not_stick()
    test_itabashi_nc_led_off_fires_event_and_night_lights()
    test_itabashi_nc_led_off_sticks_then_led_on_clears()
    test_chatter_five_in_ten_minutes_holds_relays_and_keeps_event()
    test_firmware_wires_contact_before_chatter()
    print("di contact nc tests ok")
