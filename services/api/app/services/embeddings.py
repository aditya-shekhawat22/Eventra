"""Embeddings. Default: a deterministic local feature-hashing embedder (no network, no model
download) - adequate for lexical-semantic recall in fixture mode, NOT a neural model.
If LLM_EMBEDDING_MODEL is configured the provider's /embeddings endpoint is used with
dimensions=384 to match the vector column."""
from __future__ import annotations

import hashlib
import math
import re

import httpx

from ..config import get_settings
from ..models import EMBED_DIM

_TOKEN = re.compile(r"[\w]+", re.UNICODE)
LOCAL_MODEL_ID = "local-hash-384-v1"


def _features(text: str):
    toks = [t.casefold() for t in _TOKEN.findall(text)]
    for t in toks:
        yield "w:" + t, 1.0
        if len(t) > 4:
            for i in range(len(t) - 2):
                yield "c:" + t[i:i + 3], 0.25
    for a, b in zip(toks, toks[1:]):
        yield f"b:{a}_{b}", 0.5


def local_embed(text: str) -> list[float]:
    v = [0.0] * EMBED_DIM
    for f, w in _features(text):
        h = hashlib.blake2b(f.encode(), digest_size=8).digest()
        idx = int.from_bytes(h[:4], "little") % EMBED_DIM
        sign = 1.0 if h[4] & 1 else -1.0
        v[idx] += sign * w
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


def model_id() -> str:
    s = get_settings()
    return s.llm_embedding_model if (s.llm_base_url and s.llm_embedding_model) else LOCAL_MODEL_ID


def embed_many(texts: list[str]) -> list[list[float]]:
    s = get_settings()
    if not (s.llm_base_url and s.llm_embedding_model):
        return [local_embed(t) for t in texts]
    out: list[list[float]] = []
    with httpx.Client(timeout=s.llm_timeout_seconds) as c:
        for i in range(0, len(texts), 64):
            r = c.post(s.llm_base_url.rstrip("/") + "/embeddings",
                       headers={"Authorization": f"Bearer {s.llm_api_key}"} if s.llm_api_key else {},
                       json={"model": s.llm_embedding_model, "input": texts[i:i + 64], "dimensions": EMBED_DIM})
            r.raise_for_status()
            for d in r.json()["data"]:
                if len(d["embedding"]) != EMBED_DIM:
                    raise RuntimeError(f"Embedding model returned {len(d['embedding'])} dims; {EMBED_DIM} required")
                out.append(d["embedding"])
    return out


def embed(text: str) -> list[float]:
    return embed_many([text])[0]
