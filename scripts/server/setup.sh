#!/usr/bin/env bash
# Base setup of the production server: a clean Ubuntu 24.04 with docker, no control panel. Safe to re-run.
# Docs: docs/deployment.md, «Сервер прода».
#
# Run as root, from a copy of this directory on the server:
#   DEPLOY_PUBLIC_KEY='ssh-ed25519 AAAA... deploy' bash setup.sh
#
# Does not deploy the application and does not issue certificates (issue-certificate.sh, once DNS points here).
set -euo pipefail

: "${DEPLOY_PUBLIC_KEY:?public key of the deploy user}"
cd "$(dirname "$0")"
test "$(id -u)" = 0 || { echo 'setup: run as root' >&2; exit 1; }
# Password logins get switched off below: without a key nobody could come back.
test -s /root/.ssh/authorized_keys || { echo 'setup: root has no SSH key' >&2; exit 1; }

step() { echo; echo "== $1"; }

step 'packages'
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
apt-get update -q
# --with-new-pkgs: a new kernel comes as a new package and is held back without it.
apt-get -y -q -o Dpkg::Options::=--force-confold --with-new-pkgs upgrade
apt-get -y -q install nginx certbot postgresql postgresql-contrib ufw rsync bind9-dnsutils unattended-upgrades
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF

step 'swap 2 GB'
if ! swapon --show=NAME --noheadings | grep -qx /swapfile; then
  test -f /swapfile || { fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile; }
  swapon /swapfile
fi
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
cat > /etc/sysctl.d/60-klendo.conf <<'CONF'
# Swap is a reserve for the minutes of a deploy, not working memory.
vm.swappiness = 10
# Postgres listens on the docker bridge address, which may appear after Postgres starts.
net.ipv4.ip_nonlocal_bind = 1
CONF
sysctl -q --system

step 'deploy user'
# Containers read ./secrets and .env as UID 1000, so the deploy user must have it. The cloud image gives this UID to
# the stock user `ubuntu`: it is renamed and loses sudo.
if ! id klendo-deploy >/dev/null 2>&1; then
  if [ "$(getent passwd 1000 | cut -d: -f1)" = ubuntu ]; then
    usermod -l klendo-deploy -d /home/klendo-deploy -m -c 'Klendo deploy' ubuntu
    groupmod -n klendo-deploy ubuntu
  else
    useradd -m -u 1000 -s /bin/bash klendo-deploy
  fi
fi
test "$(id -u klendo-deploy)" = 1000 || { echo 'setup: klendo-deploy must have UID 1000' >&2; exit 1; }
usermod -G docker klendo-deploy
passwd -q -l klendo-deploy
if [ -f /etc/sudoers.d/90-cloud-init-users ]; then
  sed -i '/^ubuntu /d' /etc/sudoers.d/90-cloud-init-users
  visudo -cq
fi
install -d -m 700 -o klendo-deploy -g klendo-deploy /home/klendo-deploy/.ssh
printf '%s\n' "$DEPLOY_PUBLIC_KEY" > /home/klendo-deploy/.ssh/authorized_keys
chown klendo-deploy:klendo-deploy /home/klendo-deploy/.ssh/authorized_keys
chmod 600 /home/klendo-deploy/.ssh/authorized_keys
for dir in core frontend bots widget; do
  install -d -m 755 -o klendo-deploy -g klendo-deploy "/opt/klendo-$dir"
done
install -d -m 700 -o klendo-deploy -g klendo-deploy /opt/klendo-core/secrets

step 'docker'
# A fixed range for the networks: the firewall and pg_hba let exactly 172.16.0.0/12 reach Postgres.
cat > /tmp/daemon.json <<'CONF'
{
  "bip": "172.17.0.1/16",
  "default-address-pools": [{ "base": "172.20.0.0/14", "size": 24 }],
  "live-restore": true,
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "3" }
}
CONF
dockerd --validate --config-file /tmp/daemon.json
if ! cmp -s /tmp/daemon.json /etc/docker/daemon.json; then
  install -m 644 /tmp/daemon.json /etc/docker/daemon.json
  systemctl restart docker
fi
rm -f /tmp/daemon.json

step 'postgres'
pg_version="$(ls /etc/postgresql | sort -n | tail -n 1)"
pg_dir="/etc/postgresql/$pg_version/main"
cat > "$pg_dir/conf.d/klendo.conf" <<'CONF'
# Not reachable from the internet: only this host and the docker containers on it.
listen_addresses = 'localhost,172.17.0.1'
timezone = 'UTC'
password_encryption = 'scram-sha-256'
shared_buffers = '512MB'
effective_cache_size = '2GB'
work_mem = '16MB'
maintenance_work_mem = '256MB'
random_page_cost = 1.1
checkpoint_completion_target = 0.9
idle_in_transaction_session_timeout = '5min'
log_min_duration_statement = '500ms'
CONF
hba='host    klendo          klendo          172.16.0.0/12           scram-sha-256'
hba_monitor='host    klendo          klendo_monitor  172.16.0.0/12           scram-sha-256'
for line in "$hba" "$hba_monitor"; do
  grep -qxF "$line" "$pg_dir/pg_hba.conf" || echo "$line" >> "$pg_dir/pg_hba.conf"
done
# Checksums reveal pages damaged on the disk. They are switched on with the server stopped, so once, while it is empty.
if [ "$(cd /tmp && sudo -u postgres psql -Atc 'show data_checksums')" != on ]; then
  systemctl stop "postgresql@$pg_version-main"
  sudo -u postgres "/usr/lib/postgresql/$pg_version/bin/pg_checksums" --enable -D "/var/lib/postgresql/$pg_version/main"
fi
systemctl restart "postgresql@$pg_version-main"
if [ ! -s /root/klendo-db.env ]; then
  (umask 077 && echo "DOCKER_DATABASE_URL=postgresql://klendo:$(openssl rand -hex 24)@host.docker.internal:5432/klendo" \
    > /root/klendo-db.env)
fi
if ! grep -q '^POSTGRES_EXPORTER_DSN=' /root/klendo-db.env; then
  echo "POSTGRES_EXPORTER_DSN=postgresql://klendo_monitor:$(openssl rand -hex 24)@host.docker.internal:5432/klendo?sslmode=disable" \
    >> /root/klendo-db.env
fi
monitor_password="$(sed -nE 's#.*klendo_monitor:([0-9a-f]+)@.*#\1#p' /root/klendo-db.env)"
db_password="$(sed -nE 's#.*klendo:([0-9a-f]+)@.*#\1#p' /root/klendo-db.env)"
cd /tmp
if [ "$(sudo -u postgres psql -Atc "select 1 from pg_roles where rolname = 'klendo'")" != 1 ]; then
  sudo -u postgres psql -qc 'create role klendo login'
fi
# Metrics only (docs/metrics.md): it does not read the tables.
if [ "$(sudo -u postgres psql -Atc "select 1 from pg_roles where rolname = 'klendo_monitor'")" != 1 ]; then
  sudo -u postgres psql -qc 'create role klendo_monitor login in role pg_monitor'
fi
# Over stdin: the password must not show up in the process list.
echo "alter role klendo password '$db_password'; alter role klendo_monitor password '$monitor_password'" | sudo -u postgres psql -q
if [ "$(sudo -u postgres psql -Atc "select 1 from pg_database where datname = 'klendo'")" != 1 ]; then
  # The same collation as on stage: it sets the order of Russian names.
  sudo -u postgres createdb -O klendo -T template0 -E UTF8 --locale=en_US.UTF-8 klendo
fi
cd - >/dev/null

step 'nginx'
install -d -m 711 /var/www/httpd-logs
install -d -m 755 /var/www/letsencrypt
rm -f /etc/nginx/sites-enabled/default
sed -i -E 's/^(\s*)ssl_protocols .*/\1ssl_protocols TLSv1.2 TLSv1.3;/' /etc/nginx/nginx.conf
install -m 644 nginx/klendo-proxy.conf /etc/nginx/snippets/klendo-proxy.conf
install -m 644 nginx/klendo-http.conf /etc/nginx/conf.d/klendo-http.conf
install -m 644 nginx/klendo-https.conf /etc/nginx/klendo-https.conf
if [ -e /etc/letsencrypt/live/klendo.by/fullchain.pem ]; then
  install -m 644 nginx/klendo-https.conf /etc/nginx/conf.d/klendo-https.conf
fi
cat > /etc/logrotate.d/klendo-nginx <<'CONF'
/var/www/httpd-logs/*.log {
  daily
  rotate 14
  missingok
  notifempty
  compress
  delaycompress
  create 0640 www-data adm
  sharedscripts
  postrotate
    invoke-rc.d nginx rotate >/dev/null 2>&1
  endscript
}
CONF
install -d /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nnginx -t && systemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
nginx -t
systemctl enable -q nginx
systemctl reload-or-restart nginx

step 'journal size'
install -d /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=500M\n' > /etc/systemd/journald.conf.d/klendo.conf
systemctl restart systemd-journald

step 'firewall'
# Docker publishes ports past ufw, so every `ports:` in the compose files must stay on 127.0.0.1.
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow proto tcp from 172.16.0.0/12 to 172.17.0.1 port 5432 >/dev/null
ufw --force enable

step 'ssh: keys only'
# sshd keeps the first value it reads: 00- goes before the files of the cloud image, which allow passwords.
cat > /etc/ssh/sshd_config.d/00-klendo.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
X11Forwarding no
CONF
sshd -t
systemctl restart ssh

echo
echo 'setup: done'
if [ -f /var/run/reboot-required ]; then echo 'setup: reboot required'; fi
