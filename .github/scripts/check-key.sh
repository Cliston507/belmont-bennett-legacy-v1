#!/usr/bin/env bash
# Passes only if VAULT_KEY matches the saved SHA-256 fingerprint. Never prints the key.
set -euo pipefail

fail() { echo "::error::Handshake failed: $1"; exit 1; }

[ -n "${VAULT_KEY:-}" ] || fail "the VAULT_HANDSHAKE_KEY secret is missing."
[ -n "${EXPECTED_SHA256:-}" ] || fail "the VAULT_HANDSHAKE_SHA256 variable is missing."

expected=$(printf '%s' "$EXPECTED_SHA256" | tr -d '[:space:]' | tr 'A-F' 'a-f')
[[ "$expected" =~ ^[0-9a-f]{64}$ ]] || fail "VAULT_HANDSHAKE_SHA256 is not a SHA-256 fingerprint."

actual=$(printf '%s' "$VAULT_KEY" | sha256sum | cut -d' ' -f1)
[ "$actual" = "$expected" ] || fail "the key does not match."

echo "Handshake verified: $(date -u '+%Y-%m-%d %H:%M:%S UTC')" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
