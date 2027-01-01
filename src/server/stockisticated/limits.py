import time
from collections import OrderedDict

from fastapi import HTTPException, Request

PER_MINUTE = 120
MAX_CLIENTS = 10_000

_clients: OrderedDict[str, tuple[float, float]] = OrderedDict()


def limit(request: Request):
    ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    tokens, last = _clients.pop(ip, (PER_MINUTE, now))
    tokens = min(PER_MINUTE, tokens + (now - last) * PER_MINUTE / 60)
    if tokens < 1:
        _clients[ip] = (tokens, now)
        raise HTTPException(429, "Too many requests", {"Retry-After": "1"})
    _clients[ip] = (tokens - 1, now)
    if len(_clients) > MAX_CLIENTS:
        _clients.popitem(last=False)
