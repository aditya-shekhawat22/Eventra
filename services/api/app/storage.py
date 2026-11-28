"""Object storage: S3-compatible (MinIO locally) with a filesystem backend for unit tests.
Object keys are internal and never returned to clients; downloads stream through the API
after an authorisation check."""
from __future__ import annotations

import os
import pathlib
import uuid
from functools import lru_cache

from .config import get_settings


class LocalStore:
    def __init__(self, root: str):
        self.root = pathlib.Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def _p(self, key: str) -> pathlib.Path:
        p = (self.root / key).resolve()
        if not str(p).startswith(str(self.root.resolve())):
            raise ValueError("invalid key")
        return p

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream"):
        p = self._p(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def get(self, key: str) -> bytes:
        return self._p(key).read_bytes()

    def delete(self, key: str):
        try:
            os.remove(self._p(key))
        except FileNotFoundError:
            pass

    def exists(self, key: str) -> bool:
        return self._p(key).exists()


class S3Store:
    def __init__(self):
        import boto3
        from botocore.config import Config

        s = get_settings()
        self.bucket = s.s3_bucket
        self.c = boto3.client("s3", endpoint_url=s.s3_endpoint, aws_access_key_id=s.s3_access_key,
                              aws_secret_access_key=s.s3_secret_key, region_name="us-east-1",
                              config=Config(signature_version="s3v4", s3={"addressing_style": "path"}))
        self._ensured = False

    def _ensure(self):
        if self._ensured:
            return
        try:
            self.c.head_bucket(Bucket=self.bucket)
        except Exception:
            self.c.create_bucket(Bucket=self.bucket)
        self._ensured = True

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream"):
        self._ensure()
        self.c.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)

    def get(self, key: str) -> bytes:
        self._ensure()
        return self.c.get_object(Bucket=self.bucket, Key=key)["Body"].read()

    def delete(self, key: str):
        self._ensure()
        self.c.delete_object(Bucket=self.bucket, Key=key)

    def exists(self, key: str) -> bool:
        self._ensure()
        try:
            self.c.head_object(Bucket=self.bucket, Key=key)
            return True
        except Exception:
            return False

    def ping(self) -> bool:
        self._ensure()
        return True


@lru_cache
def store():
    s = get_settings()
    return LocalStore(s.local_storage_dir) if s.storage_backend == "local" else S3Store()


def new_key(workspace_id: uuid.UUID, kind: str, ext: str = "") -> str:
    ext = ext if not ext or ext.startswith(".") else "." + ext
    return f"ws/{workspace_id}/{kind}/{uuid.uuid4().hex}{ext}"
