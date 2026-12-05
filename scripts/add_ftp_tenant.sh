#!/bin/bash
# 現場ごとの FTP ユーザーを足す。
# 既存の現場行は消さず、同じコードだけ差し替える。
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "root で実行してください" >&2
  exit 1
fi

TENANT_CODE="${1:-}"
FTP_USER="${2:-}"
HOME_SITE="${3:-}"
SECURITY_SITE="${4:-}"
DISPLAY_NAME="${5:-}"

if [[ -z "$TENANT_CODE" || -z "$FTP_USER" || -z "$HOME_SITE" || -z "$SECURITY_SITE" ]]; then
  echo "使い方: add_ftp_tenant.sh TENANT USER HOME_SITE SECURITY_SITE [表示名]" >&2
  exit 1
fi

if [[ -z "$DISPLAY_NAME" ]]; then
  DISPLAY_NAME="$TENANT_CODE"
fi

INBOX="/var/tisly/ftp"
HOME_DIR="${INBOX}/${TENANT_CODE}"
CRED_DIR="/etc/tisly/ftp-credentials"
TENANT_FILE="${INBOX}/tenants.json"
USERLIST="/etc/vsftpd.userlist"

install -d -m 755 "$INBOX"
install -d -m 700 "$CRED_DIR"
install -d -m 750 "$HOME_DIR"

if ! id "$FTP_USER" >/dev/null 2>&1; then
  useradd \
    --system \
    --home-dir "$HOME_DIR" \
    --shell /usr/sbin/nologin \
    --no-create-home \
    "$FTP_USER"
fi
usermod --home "$HOME_DIR" --shell /usr/sbin/nologin "$FTP_USER"

CRED_FILE="${CRED_DIR}/${TENANT_CODE}"
if [[ -n "${TISLY_FTP_PASSWORD:-}" ]]; then
  PASSWORD="$TISLY_FTP_PASSWORD"
elif [[ -s "$CRED_FILE" ]]; then
  # 既存の現場パスワードは維持する。
  # 再実行で録画機を締め出さない。
  PASSWORD="$(tr -d '\r\n' < "$CRED_FILE")"
else
  raw="$(openssl rand -base64 48)"
  PASSWORD="$(printf '%s' "$raw" | tr -dc 'A-Za-z0-9' | cut -c1-20)"
fi

printf '%s:%s\n' "$FTP_USER" "$PASSWORD" | chpasswd
install -d -m 700 "$CRED_DIR"
printf '%s\n' "$PASSWORD" > "${CRED_DIR}/${TENANT_CODE}"
chmod 600 "${CRED_DIR}/${TENANT_CODE}"

chown "${FTP_USER}:${FTP_USER}" "$HOME_DIR"
chmod 750 "$HOME_DIR"

touch "$USERLIST"
if ! grep -qx "$FTP_USER" "$USERLIST"; then
  printf '%s\n' "$FTP_USER" >> "$USERLIST"
fi
if [[ -f /etc/ftpusers ]] && grep -qx "$FTP_USER" /etc/ftpusers; then
  grep -vx "$FTP_USER" /etc/ftpusers > /etc/ftpusers.tisly.tmp
  mv /etc/ftpusers.tisly.tmp /etc/ftpusers
fi

python3 - "$TENANT_FILE" "$TENANT_CODE" "$FTP_USER" "$HOME_SITE" "$SECURITY_SITE" "$DISPLAY_NAME" <<'PY'
import json, os, sys
path, code, user, home, sec, name = sys.argv[1:]
allow = [code]
if code == "TOMS001":
    allow = ["TOMS001", "HOME001", "TESTER001"]
os.makedirs(os.path.dirname(path), exist_ok=True)
data = {"tenants": []}
if os.path.exists(path):
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except Exception:
        data = {"tenants": []}
kept = []
for row in data.get("tenants") or []:
    if str(row.get("tenantCode") or "") != code:
        kept.append(row)
kept.append({
    "tenantCode": code,
    "ftpUser": user,
    "customerCode": code,
    "homeSiteId": home,
    "securitySiteId": sec,
    "displayName": name,
    "allowCustomerCodes": allow,
})
with open(path, "w", encoding="utf-8") as fh:
    json.dump({"tenants": kept}, fh, ensure_ascii=False, indent=2)
    fh.write("\n")
os.chmod(path, 0o644)
PY

if systemctl list-unit-files vsftpd.service >/dev/null 2>&1; then
  systemctl reload vsftpd || systemctl restart vsftpd
fi

echo "FTP_TENANT=${TENANT_CODE}"
echo "FTP_USER=${FTP_USER}"
echo "FTP_PASSWORD=${PASSWORD}"
echo "FTP_HOME=${HOME_DIR}"
echo "FTP_REMOTE=/"
