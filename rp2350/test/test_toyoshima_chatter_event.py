"""張り付き退避でも /event を残し、次の立上りでライトを戻す。"""

import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "firmware"))

import toyoshima_security as ts
from lib.tisly_chatter_guard import STUCK_MS


def _night_ctrl(events, outputs):
    def set_ch(ch, on):
        outputs[ch] = on

    def send_event(building, di, message):
        events.append((building, di, message))
        return True

    ctrl = ts.ToyoshimaMainHouseController(set_ch, send_event)
    ctrl.apply_rules(
        {
            "force_relay_test": False,
            "security_mode": "2STEP",
            "guardMode": "scheduled",
            "light_start": "16:11",
            "light_end": "06:45",
            "jstMinutes": 17 * 60 + 27,
        }
    )
    ctrl._ntp_utc_ready = False
    return ctrl


def test_retreat_still_sends_event_without_relay():
    events = []
    outputs = {}
    ctrl = _night_ctrl(events, outputs)
    ctrl.chatter.note_level(1, 0, True)
    ctrl.chatter.note_level(1, STUCK_MS, True)
    assert ctrl.chatter.relays_paused(1)
    with patch.object(ts.asyncio, "create_task", MagicMock()):
        ctrl.on_di_edge(1, "off", "on")
    assert events == [("main", 1, "外側・遠センサー検知")]
    assert outputs.get(1) is not True


def test_stuck_release_lets_next_edge_light():
    events = []
    outputs = {}
    ctrl = _night_ctrl(events, outputs)
    ctrl.chatter.note_level(1, 0, True)
    ctrl.chatter.note_level(1, STUCK_MS, True)
    ctrl.chatter.note_level(1, STUCK_MS + 50, False)
    assert ctrl.chatter.relays_paused(1) is False
    with patch.object(ts.asyncio, "create_task", MagicMock()):
        ctrl.on_di_edge(1, "off", "on")
    assert events[-1][0:2] == ("main", 1)
    assert outputs.get(1) is True


def test_boot_latch_only_rewrites_active_inputs():
    states = {"1": "on", "2": "off", "3": "off"}

    def active(di):
        return di == 1

    released = ts.release_boot_latch(states, active)
    assert released == [1]
    assert states["1"] == "off"
    assert states["2"] == "off"


def test_chatter_noise_still_waits_fifteen_minutes():
    events = []
    outputs = {}
    ctrl = _night_ctrl(events, outputs)
    now = 0
    for _ in range(5):
        ctrl.chatter.note_abort(2, now)
        now += 1000
    assert ctrl.chatter.relays_paused(2)
    with patch.object(ts.asyncio, "create_task", MagicMock()):
        ctrl.on_di_edge(2, "off", "on")
    assert events[-1][1] == 2
    assert outputs.get(1) is not True
    assert outputs.get(2) is not True


if __name__ == "__main__":
    test_retreat_still_sends_event_without_relay()
    test_stuck_release_lets_next_edge_light()
    test_boot_latch_only_rewrites_active_inputs()
    test_chatter_noise_still_waits_fifteen_minutes()
    print("toyoshima chatter event tests ok")
