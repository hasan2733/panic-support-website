#!/usr/bin/env python3
"""Build the eval-only Tier-1 static token table.

Source (free, MIT): https://huggingface.co/minishlab/potion-multilingual-128M
The model is a 500,353 x 256 float32 static embedding table. This script
prunes it to 14,000 rows: every Bengali-script token in the tokenizer, the
special/boundary tokens, and the highest-scoring Latin tokens. Vectors are
L2-normalised and quantised to int8 with a fixed scale of 127.

The output is committed so CI never downloads anything:
  src/features/companion/eval/tier1/assets/tier1-table.bin
  src/features/companion/eval/tier1/assets/tier1-vocab.json

Reproduce:
  python3 -m venv /tmp/tier1-venv
  /tmp/tier1-venv/bin/pip install numpy safetensors
  mkdir -p /tmp/potion
  curl -L -o /tmp/potion/model.safetensors \
    https://huggingface.co/minishlab/potion-multilingual-128M/resolve/main/model.safetensors
  curl -L -o /tmp/potion/tokenizer.json \
    https://huggingface.co/minishlab/potion-multilingual-128M/resolve/main/tokenizer.json
  /tmp/tier1-venv/bin/python scripts/build-tier1-table.py \
    --model /tmp/potion/model.safetensors \
    --tokenizer /tmp/potion/tokenizer.json

This is asset generation, not production retrieval. Nothing in the app
imports the table.
"""

import argparse
import hashlib
import json
import re
from pathlib import Path

import numpy as np
from safetensors import safe_open

TARGET_ROWS = 14_000
DIM = 256
SCALE = 127
SPECIAL = ["[PAD]", "[UNK]", "<s>", "</s>", "▁", "▁▁"]
BN_RE = re.compile(r"[\u0980-\u09ff]")
LATIN_RE = re.compile(r"[A-Za-z]")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--tokenizer", type=Path, required=True)
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path(__file__).resolve().parents[1]
        / "src/features/companion/eval/tier1/assets",
    )
    args = parser.parse_args()

    tokenizer_raw = json.loads(args.tokenizer.read_text())
    vocab = tokenizer_raw["model"]["vocab"]
    scores = {token: score for token, score in vocab}
    token_ids = {token: i for i, (token, _) in enumerate(vocab)}
    selected: list[str] = []
    seen: set[str] = set()

    def add(token: str) -> None:
        if token in seen or token not in token_ids:
            return
        seen.add(token)
        selected.append(token)

    for token in SPECIAL:
        add(token)

    bn_tokens = [token for token in scores if BN_RE.search(token)]
    for token in sorted(bn_tokens, key=lambda t: scores[t], reverse=True):
        add(token)

    latin_tokens = [
        token
        for token in scores
        if LATIN_RE.search(token) and not BN_RE.search(token)
    ]
    for token in sorted(latin_tokens, key=lambda t: scores[t], reverse=True):
        if len(selected) >= TARGET_ROWS:
            break
        add(token)

    if len(selected) < TARGET_ROWS:
        rest = [
            token
            for token in scores
            if token not in seen and not BN_RE.search(token)
        ]
        for token in sorted(rest, key=lambda t: scores[t], reverse=True):
            if len(selected) >= TARGET_ROWS:
                break
            add(token)

    selected = selected[:TARGET_ROWS]
    ids = [token_ids[token] for token in selected]

    with safe_open(str(args.model), framework="np") as fh:
        embeddings = fh.get_tensor("embeddings")

    if embeddings.shape != (len(vocab), DIM):
        raise SystemExit(
            f"unexpected model shape {embeddings.shape}; "
            f"expected ({len(vocab)}, {DIM})"
        )

    rows = embeddings[ids].astype(np.float32)
    norms = np.linalg.norm(rows, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    rows = rows / norms
    quantised = np.clip(np.rint(rows * SCALE), -SCALE, SCALE).astype(np.int8)

    out_dir: Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    table_path = out_dir / "tier1-table.bin"
    vocab_path = out_dir / "tier1-vocab.json"
    quantised.tofile(table_path)

    metadata = {
        "format": "tier1-static-int8-v1",
        "dim": DIM,
        "scale": SCALE,
        "rows": len(selected),
        "tokens": selected,
        "scores": [round(scores[token] * 1000) for token in selected],
        "source": {
            "model": "minishlab/potion-multilingual-128M",
            "url": "https://huggingface.co/minishlab/potion-multilingual-128M",
            "license": "MIT",
            "modelSha256": sha256(args.model),
            "tokenizerSha256": sha256(args.tokenizer),
            "selection": (
                "all Bengali-script tokens, special tokens, then top Latin "
                "tokens by unigram score; vectors L2-normalised and int8 "
                f"quantised at scale {SCALE}"
            ),
        },
        "tableBytes": table_path.stat().st_size,
        "vocabBytes": 0,
    }
    vocab_path.write_text(
        json.dumps(metadata, ensure_ascii=False, separators=(",", ":")) + "\n"
    )
    # Rewrite with the final JSON byte count, so the report can state the
    # real total rather than an estimate.
    metadata["vocabBytes"] = vocab_path.stat().st_size
    vocab_path.write_text(
        json.dumps(metadata, ensure_ascii=False, separators=(",", ":")) + "\n"
    )
    print(
        f"{len(selected)} rows, table={table_path.stat().st_size} bytes, "
        f"vocab={vocab_path.stat().st_size} bytes, "
        f"total={table_path.stat().st_size + vocab_path.stat().st_size} bytes"
    )
    print(
        f"bengali={len(bn_tokens)} latin={sum(1 for t in selected if LATIN_RE.search(t))} "
        f"special={sum(1 for t in selected if t in SPECIAL)}"
    )


if __name__ == "__main__":
    main()
