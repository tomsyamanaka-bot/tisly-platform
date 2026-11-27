"""豊島邸の次期 main に足す復旧。
配信マップには入れない。
版を上げるまで実機へ出さない。
config.py 以外の独自 import はしない。
"""

LINK_FAILS_REINIT = 5
LINK_FAILS_RESET = 10
DHCP_RECOVER_MS = 10000
RECOVER_SLICE_MS = 400
# Waveshare RP2350-POE-ETH-8DI-8RO の W5500。
W5500_SPI_ID = 0
W5500_SCK = 34
W5500_MOSI = 35
W5500_MISO = 36
W5500_CS = 33
W5500_RST = 25
W5500_INT = 32


def sleep_slices(total_ms, kick, sleep_ms, slice_ms=None):
    """1 秒以上まとめない。
    400ms ごとに給餌する。
    """
    left = int(total_ms)
    step = RECOVER_SLICE_MS if slice_ms is None else int(slice_ms)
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
