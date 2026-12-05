#!/bin/bash
# 階層 MKD の親を補い、制御接続を長く保つ。
# 現場パスワードと他物件のフォルダは触らない。
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "root で実行してください" >&2
  exit 1
fi

SRC="$(cd "$(dirname "$0")" && pwd)/tisly-ftp-parents.c"
SO="/usr/local/lib/tisly-ftp-parents.so"
DROP="/etc/systemd/system/vsftpd.service.d/tisly-parents.conf"

if [[ ! -f "$SRC" ]]; then
  echo "source missing: ${SRC}" >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
if ! command -v gcc >/dev/null 2>&1; then
  apt-get update -qq
  apt-get install -y gcc libc6-dev
fi

install -d -m 755 /usr/local/lib
gcc -shared -fPIC -O2 -o "$SO" "$SRC" -ldl
chmod 755 "$SO"

install -d -m 755 /etc/systemd/system/vsftpd.service.d
cat > "$DROP" <<EOF
[Service]
Environment=LD_PRELOAD=${SO}
EOF

python3 - <<'PY'
from pathlib import Path
path = Path("/etc/vsftpd.conf")
text = path.read_text(encoding="utf-8")
keys = {
    "local_umask": "022",
    "idle_session_timeout": "7200",
    "data_connection_timeout": "300",
    "connect_from_port_20": "YES",
    "port_enable": "YES",
    "xferlog_enable": "YES",
    "xferlog_file": "/var/log/vsftpd.log",
}
seen = set()
out = []
for line in text.splitlines():
    raw = line.strip()
    if not raw or raw.startswith("#") or "=" not in raw:
        out.append(line)
        continue
    key = raw.split("=", 1)[0].strip()
    if key in keys:
        out.append(f"{key}={keys[key]}")
        seen.add(key)
    else:
        out.append(line)
for key, value in keys.items():
    if key not in seen:
        out.append(f"{key}={value}")
path.write_text("\n".join(out) + "\n", encoding="utf-8")
print("VSFTPD_KEYS_OK")
PY

touch /var/log/vsftpd.log
chown syslog:adm /var/log/vsftpd.log
chmod 640 /var/log/vsftpd.log
cat > /etc/rsyslog.d/tisly-vsftpd.conf <<'EOF'
:programname, isequal, "vsftpd" /var/log/vsftpd.log
EOF
systemctl restart rsyslog
systemctl daemon-reload
systemctl restart vsftpd
systemctl is-active vsftpd
echo "FTP_PARENTS_SO=${SO}"
