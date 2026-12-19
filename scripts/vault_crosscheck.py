"""Decrypts a JS-sealed record with hashlib PBKDF2-HMAC-SHA256 and cryptography's AESGCM."""
import base64, hashlib, json, sys
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

s = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "crosscheck/vault-sample.json"))
p = s["meta"]["params"]
key = hashlib.pbkdf2_hmac("sha256", s["pass"].encode(), base64.b64decode(p["salt"]), p["iterations"], 32)
aad = f"drive-planner|v1|{s['id']}".encode()
pt = AESGCM(key).decrypt(base64.b64decode(s["rec"]["iv"]), base64.b64decode(s["rec"]["ct"]), aad)
rec = json.loads(pt)
print("decrypted:", rec["name"], rec["grid_ref"])
try:
    AESGCM(key).decrypt(base64.b64decode(s["rec"]["iv"]), base64.b64decode(s["rec"]["ct"]), b"drive-planner|v1|D9")
    print("FAIL: wrong drive id accepted"); sys.exit(1)
except Exception:
    print("wrong drive id rejected")
print("PASS" if rec["name"] == "High Wood" else "FAIL")
