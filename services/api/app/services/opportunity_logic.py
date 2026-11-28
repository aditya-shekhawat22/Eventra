"""Market opportunity scoring (M11).

Score = .35 demand + .25 inverse_competition + .25 growth + .15 feasibility, each input 0-100
and each backed by evidence. Any missing input (or input without evidence) => no final score
("insufficient evidence"). This is a transparent screening heuristic, not an investment
recommendation."""
from __future__ import annotations

DEFAULT_WEIGHTS = {"demand": 0.35, "inverse_competition": 0.25, "growth": 0.25, "feasibility": 0.15}
INPUTS = tuple(DEFAULT_WEIGHTS)


def validate_input(v) -> str | None:
    if not isinstance(v, dict):
        return "missing"
    val = v.get("value")
    if val is None:
        return "missing"
    try:
        f = float(val)
    except (TypeError, ValueError):
        return "not a number"
    if not 0 <= f <= 100:
        return "must be 0-100"
    if not v.get("evidence_ids"):
        return "no evidence"
    return None


def score(inputs: dict, weights: dict | None = None) -> dict:
    w = {**DEFAULT_WEIGHTS, **(weights or {})}
    total_w = sum(w[k] for k in INPUTS)
    if abs(total_w - 1.0) > 1e-6:
        return {"score": None, "status": "invalid_weights", "issues": {"weights": f"weights sum to {total_w:.3f}, must be 1.0"},
                "weights": w, "coverage": 0.0, "contributions": {}}
    issues = {k: e for k in INPUTS if (e := validate_input(inputs.get(k)))}
    coverage = sum(w[k] for k in INPUTS if k not in issues)
    contributions = {k: round(float(inputs[k]["value"]) * w[k], 2) for k in INPUTS if k not in issues}
    if issues:
        return {"score": None, "status": "insufficient_evidence", "issues": issues, "weights": w,
                "coverage": round(coverage, 4), "contributions": contributions}
    s = round(sum(contributions.values()), 2)
    return {"score": s, "status": "scored", "issues": {}, "weights": w, "coverage": 1.0, "contributions": contributions}


def sensitivity(inputs: dict, weights: dict | None = None, delta: float = 10.0) -> list[dict]:
    """Score change when each input moves +/- delta points (clamped to 0-100)."""
    base = score(inputs, weights)
    if base["score"] is None:
        return []
    out = []
    for k in INPUTS:
        row = {"input": k, "base": base["score"]}
        for sign, label in ((-1, "minus"), (1, "plus")):
            mod = {kk: dict(vv) for kk, vv in inputs.items()}
            mod[k]["value"] = max(0.0, min(100.0, float(mod[k]["value"]) + sign * delta))
            row[label] = score(mod, weights)["score"]
        row["swing"] = round(row["plus"] - row["minus"], 2)
        out.append(row)
    return sorted(out, key=lambda r: -r["swing"])
