"""读取并核验不可变研究快照。"""

import json
from datetime import date
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from typing import Any


class SnapshotError(ValueError):
    def __init__(self, code, message):
        self.code = code
        super().__init__(f"{code}: {message}")


def reject_constant(value):
    raise ValueError(value)


def _require(condition):
    if not condition:
        raise ValueError()


def _positive(value):
    return type(value) in (int, Decimal) and value > 0


def _ordered(rows):
    _require(isinstance(rows, list) and rows)
    last = ""
    for row in rows:
        day = row["date"]
        _require(date.fromisoformat(day).isoformat() == day and day > last)
        last = day
        yield row


def _validate(doc):
    _require(type(doc["schemaVersion"]) is int and doc["schemaVersion"] == 1)
    _require(doc["adjustment"] == "raw")
    for key in ("symbol", "exchange", "benchmark", "source"):
        _require(isinstance(doc[key], str) and doc[key].strip())
    for row in _ordered(doc["benchmarkBars"]):
        _require(_positive(row["close"]))
    for row in _ordered(doc["sessions"]):
        _require(isinstance(row["evidenceRef"], str) and row["evidenceRef"].strip())
        _require(row["corporateAction"] == "none")
        bar = row["bar"]
        if row["status"] == "suspended":
            _require(bar is None)
            continue
        _require(row["status"] == "trading")
        _require(type(row["lotSize"]) is int and row["lotSize"] > 0)
        _require(all(_positive(row[k]) for k in ("previousClose", "priceTick", "upperLimit", "lowerLimit")))
        _require(all(_positive(bar[k]) for k in ("open", "high", "low", "close")))
        _require(row["lowerLimit"] <= bar["open"] <= row["upperLimit"])
        for key in ("open", "close"):
            _require(bar["low"] <= bar[key] <= bar["high"])
        for key in ("volumeShares", "turnoverYuan"):
            _require(type(bar[key]) in (int, Decimal) and bar[key] >= 0)
        _require(bar["volumeShares"] % 1 == 0)


def read_research_snapshot(path: str | Path, expected_sha256: str) -> dict[str, Any]:
    try:
        raw = Path(path).read_bytes()
    except OSError:
        raise SnapshotError("SNAPSHOT_UNAVAILABLE", f"无法读取快照 {expected_sha256}") from None
    if sha256(raw).hexdigest() != expected_sha256:
        raise SnapshotError("SNAPSHOT_HASH_MISMATCH", "快照摘要不匹配")
    try:
        doc = json.loads(raw.decode("utf-8"), parse_float=Decimal, parse_constant=reject_constant)
        _validate(doc)
        return doc
    except (ValueError, KeyError, TypeError, ArithmeticError):
        raise SnapshotError("SNAPSHOT_INVALID", "快照格式或行情无效") from None
