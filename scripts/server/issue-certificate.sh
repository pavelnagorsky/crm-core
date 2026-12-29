#!/usr/bin/env bash
# Issues one Let's Encrypt certificate for all production names and opens the HTTPS sites. Safe to re-run.
# Run as root on the server after setup.sh, once every name below points to this server.
# certbot.timer renews the certificate, the hook from setup.sh reloads nginx.
set -euo pipefail

names=(klendo.by www.klendo.by api.klendo.by widget.klendo.by mcp.klendo.by grafana.klendo.by)
server_ip="$(ip -4 route get 1.1.1.1 | grep -oE 'src [0-9.]+' | cut -d' ' -f2)"

# Let's Encrypt limits failed attempts, so DNS is checked first. The name servers of the zone, as Let's Encrypt
# does: public resolvers remember for hours that a new name did not exist.
ready=1
for name in "${names[@]}"; do
  found="$({ dig +short +time=3 @ns1.hostfly.by "$name" A; dig +short +time=3 @ns2.hostfly.by "$name" A; } | grep -E '^[0-9.]+$' | sort -u | tr '\n' ' ' || true)"
  if [ "$found" != "$server_ip " ]; then
    echo "certificate: $name points to '${found% }', expected $server_ip" >&2
    ready=0
  fi
done
test "$ready" = 1 || exit 1

args=()
for name in "${names[@]}"; do args+=(-d "$name"); done
certbot certonly --webroot -w /var/www/letsencrypt --cert-name klendo.by "${args[@]}" \
  --non-interactive --agree-tos --register-unsafely-without-email --keep-until-expiring --expand

install -m 644 /etc/nginx/klendo-https.conf /etc/nginx/conf.d/klendo-https.conf
if ! nginx -t; then
  rm -f /etc/nginx/conf.d/klendo-https.conf
  exit 1
fi
systemctl reload nginx
echo 'certificate: HTTPS sites are open'
