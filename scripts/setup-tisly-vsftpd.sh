#!/bin/bash
# ConoHa VPS に vsftpd を入れる。
# 現場ユーザーは add_ftp_tenant.sh で足す。
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "root で実行してください" >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y vsftpd python3 openssl

PASV_IP="$(ip -4 route get 1.1.1.1 | awk '{
  for (i = 1; i <= NF; i++) if ($i == "src") { print $(i + 1); exit }
}')"
if [[ -z "$PASV_IP" ]]; then
  echo "公開 IPv4 を取得できません" >&2
  exit 1
fi

install -d -m 755 /var/tisly/ftp
install -d -m 750 /var/tisly/nvr-snapshots
install -d -m 755 /var/run/vsftpd/empty

if [[ ! -f /etc/vsftpd.conf.tisly-orig && -f /etc/vsftpd.conf ]]; then
  cp -a /etc/vsftpd.conf /etc/vsftpd.conf.tisly-orig
fi

cat > /etc/vsftpd.conf <<EOF
# TISLY_NVR_FTP
listen=YES
listen_ipv6=NO
listen_port=55221
anonymous_enable=NO
local_enable=YES
write_enable=YES
local_umask=022
chroot_local_user=YES
allow_writeable_chroot=YES
secure_chroot_dir=/var/run/vsftpd/empty
pam_service_name=vsftpd
ssl_enable=NO
pasv_enable=YES
pasv_min_port=40000
pasv_max_port=40100
pasv_address=${PASV_IP}
pasv_promiscuous=NO
userlist_enable=YES
userlist_file=/etc/vsftpd.userlist
userlist_deny=NO
utf8_filesystem=YES
seccomp_sandbox=NO
tcp_wrappers=NO
syslog_enable=YES
ftpd_banner=TiSLY NVR FTP
idle_session_timeout=7200
data_connection_timeout=300
connect_from_port_20=YES
port_enable=YES
xferlog_enable=YES
xferlog_file=/var/log/vsftpd.log
EOF

if ! grep -qx '/usr/sbin/nologin' /etc/shells; then
  echo '/usr/sbin/nologin' >> /etc/shells
fi

touch /etc/vsftpd.userlist
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
bash "${SCRIPT_DIR}/install-tisly-ftp-parents.sh"
systemctl enable vsftpd
systemctl restart vsftpd

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q 'Status: active'; then
  ufw allow 55221/tcp
  ufw allow 40000:40100/tcp
fi

INPUT_POLICY="$(iptables -S INPUT 2>/dev/null | head -n 1 || true)"
if [[ "$INPUT_POLICY" == "-P INPUT DROP" ]]; then
  iptables -C INPUT -p tcp --dport 55221 -j ACCEPT 2>/dev/null \
    || iptables -I INPUT -p tcp --dport 55221 -j ACCEPT
  iptables -C INPUT -p tcp --dport 40000:40100 -j ACCEPT 2>/dev/null \
    || iptables -I INPUT -p tcp --dport 40000:40100 -j ACCEPT
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
bash "${SCRIPT_DIR}/add_ftp_tenant.sh" \
  TOMS001 toms001 \
  HOME-JP-ITABASHI-LIVE SEC-JP-ITABASHI-LIVE \
  "板橋自宅"

echo "PASV_ADDRESS=${PASV_IP}"
echo "FTP_PORT=55221"
echo "PASSIVE_PORTS=40000-40100"
