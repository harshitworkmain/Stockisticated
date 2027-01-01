"""Passes on two public, key-free sources that don't let web pages read them."""

import re
import time
from collections import OrderedDict

import httpx
from fastapi import HTTPException, Response

ALLOWED = re.compile(
    r"https://api\.mfapi\.in/mf/\d{1,8}\?startDate=\d{4}-\d\d-\d\d&endDate=\d{4}-\d\d-\d\d"
    r"|https://home\.treasury\.gov/resource-center/data-chart-center/interest-rates/"
    r"daily-treasury-rates\.csv/(?P<year>20\d\d)/all\?type=daily_treasury_yield_curve"
    r"&field_tdr_date_value=(?P=year)&page&_format=csv"
)
KEEP_SECONDS = 1800
KEEP_REPLIES = 500

_client = httpx.Client(headers={"User-Agent": "Stockisticated/0.4"}, timeout=15)
_replies: OrderedDict[str, tuple[float, bytes, str]] = OrderedDict()


def relay(url: str) -> Response:
    if not ALLOWED.fullmatch(url):
        raise HTTPException(400, "Not a source this server passes on")
    now = time.monotonic()
    at, body, kind = _replies.get(url, (0, b"", ""))
    if not body or now - at > KEEP_SECONDS:
        try:
            reply = _client.get(url)
            if reply.status_code == 404:
                raise HTTPException(404, "The source has nothing there")
            reply.raise_for_status()
        except httpx.HTTPError:
            raise HTTPException(502, "The source didn't answer") from None
        body, kind = reply.content, reply.headers.get("content-type", "text/plain")
        _replies.pop(url, None)
        _replies[url] = (now, body, kind)
        if len(_replies) > KEEP_REPLIES:
            _replies.popitem(last=False)
    return Response(body, media_type=kind)
