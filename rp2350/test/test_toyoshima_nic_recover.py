"""豊島邸の次期候補。配信マップの外。"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "firmware" / "next"
sys.path.insert(0, str(ROOT))

import toyoshima_nic_recover as nic  # noqa: E402


class _Nic:
    def __init__(self):
        self.trace = []

    def active(self, value):
        self.trace.append(value)


def test_same_thresholds_as_the_template():
    assert nic.LINK_FAILS_REINIT == 5
    assert nic.LINK_FAILS_RESET == 10
    assert nic.DHCP_RECOVER_MS == 10000
    assert nic.W5500_RST == 25
    fails = 0
    for _index in range(4):
        fails, action = nic.note_link_result(fails, False)
        assert action == "wait"
    fails, action = nic.note_link_result(fails, False)
    assert action == "reinit"
    fails = 9
    fails, action = nic.note_link_result(fails, False)
    assert action == "reset"
    assert fails == 10


def test_recover_slices_stay_under_half_a_second():
    board = _Nic()
    sleeps = []
    kind = nic.recover_nic(
        board,
        lambda: None,
        lambda ms: sleeps.append(ms),
        lambda: board.trace.append("rst"),
        lambda: board.trace.append("dhcp"),
        lambda: False,
        lambda: board.trace.append("static"),
    )
    assert kind == "static"
    assert board.trace[0] == "rst"
    assert False in board.trace and True in board.trace
    assert all(ms <= 500 for ms in sleeps)
    assert sum(sleeps) >= 10000
    text = Path(nic.__file__).read_text(encoding="utf-8")
    assert "import tisly_" not in text
    assert "ethernet_init" not in text


if __name__ == "__main__":
    test_same_thresholds_as_the_template()
    test_recover_slices_stay_under_half_a_second()
    print("toyoshima nic recover ok")
