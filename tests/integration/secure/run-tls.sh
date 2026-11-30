#!/usr/bin/env bash
# Generate disposable CA and endpoint identities for the local socketpair tests.
set -euo pipefail
umask 077
certs=$(mktemp -d)
trap 'rm -rf -- "$certs"' EXIT
make_key=(-newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes)
openssl req -new -x509 "${make_key[@]}" -days 2 -subj /CN=test-root -addext basicConstraints=critical,CA:TRUE \
    -keyout "$certs/ca.key" -out "$certs/ca.pem" 2>"$certs/openssl.log"
for role in server client; do
    openssl req -new "${make_key[@]}" -subj "/CN=$role" -keyout "$certs/$role.key" \
        -out "$certs/$role.csr" 2>>"$certs/openssl.log"
    printf '%s\n' 'basicConstraints=critical,CA:FALSE' "extendedKeyUsage=${role}Auth" \
        'subjectAltName=DNS:localhost,IP:127.0.0.1' >"$certs/extensions"
    openssl x509 -req -in "$certs/$role.csr" -CA "$certs/ca.pem" -CAkey "$certs/ca.key" \
        -CAcreateserial -extfile "$certs/extensions" -days 2 -out "$certs/$role.pem" 2>>"$certs/openssl.log"
done
"$1" "$certs/ca.pem" "$certs/server.pem" "$certs/server.key" "$certs/client.pem" "$certs/client.key" "$certs/file.aead" "${@:2}"
