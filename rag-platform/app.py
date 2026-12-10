#!/usr/bin/env python3
"""中醫知識庫 RAG 平台（內部試用版）。

環境變數：
  NVIDIA_API_KEY  必填，NVIDIA NIM 金鑰（只存在伺服器端）
  ACCESS_CODE     通關密碼，遠端使用者輸入後才能查詢（務必改掉預設值）
  NVIDIA_MODEL    回答模型，預設 nvidia/nemotron-3.5-lightning-30b-a3b
  NVIDIA_EMBED_MODEL  向量模型，須與建索引時相同
"""
import hashlib
import hmac
import os
import sqlite3
import struct
import time
from collections import defaultdict, deque

import httpx
import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

BASE = os.path.dirname(os.path.abspath(__file__))
NVIDIA_BASE = "https://integrate.api.nvidia.com/v1"
CHAT_MODEL = os.environ.get("NVIDIA_MODEL", "nvidia/nemotron-3.5-lightning-30b-a3b")
EMBED_MODEL = os.environ.get("NVIDIA_EMBED_MODEL", "nvidia/nemotron-3.5-embed-1b")
ACCESS_CODE = os.environ.get("ACCESS_CODE", "tcm-rag-trial")
TOP_K = int(os.environ.get("RAG_TOP_K", "5"))

# 部分環境的 NO_PROXY 含 IPv6 寫法會讓 httpx 解析失敗，先濾掉括號項目
for _var in ("NO_PROXY", "no_proxy"):
    if _var in os.environ:
        os.environ[_var] = ",".join(p for p in os.environ[_var].split(",") if "[" not in p)

app = FastAPI(title="中醫知識庫 RAG（內部試用）")

# ---- 載入索引（雲端部署時索引以加密檔 rag.db.enc 存放，用通關密碼解密） ----
_db_path = os.path.join(BASE, "rag.db")
_enc_path = os.path.join(BASE, "rag.db.enc")
if not os.path.exists(_db_path) and os.path.exists(_enc_path):
    import base64, gzip, hashlib
    from cryptography.fernet import Fernet, InvalidToken
    _key = base64.urlsafe_b64encode(hashlib.sha256(ACCESS_CODE.encode()).digest())
    try:
        _raw = gzip.decompress(Fernet(_key).decrypt(open(_enc_path, "rb").read()))
    except InvalidToken:
        raise SystemExit("ACCESS_CODE 不正確，無法解密知識庫索引 rag.db.enc")
    open(_db_path, "wb").write(_raw)
_db = sqlite3.connect(_db_path)
_rows = _db.execute("SELECT source, category, title, text, embedding FROM chunks").fetchall()
META = dict(_db.execute("SELECT key, value FROM meta").fetchall())
_db.close()
SOURCES = [(r[0], r[1], r[2], r[3]) for r in _rows]
VECS = np.array([struct.unpack(f"<{len(r[4])//4}f", r[4]) for r in _rows], dtype=np.float32)
VECS = VECS / (np.linalg.norm(VECS, axis=1, keepdims=True) + 1e-9)

# ---- 通關密碼 ----
def _token():
    return hmac.new(b"rag-platform", ACCESS_CODE.encode(), hashlib.sha256).hexdigest()

def _authed(req: Request) -> bool:
    return hmac.compare_digest(req.cookies.get("rag_auth", ""), _token())

# ---- 速率限制：每 IP 每分鐘 20 次 ----
_hits = defaultdict(deque)
def _rate_ok(ip: str) -> bool:
    now = time.time()
    q = _hits[ip]
    while q and q[0] < now - 60:
        q.popleft()
    if len(q) >= 20:
        return False
    q.append(now)
    return True

class LoginReq(BaseModel):
    code: str

class AskReq(BaseModel):
    question: str

@app.get("/")
def index():
    return FileResponse(os.path.join(BASE, "index.html"))

@app.get("/api/health")
def health():
    return {"ok": True, "chunks": len(SOURCES), "embed_model": META.get("embed_model"),
            "built_at": META.get("built_at"), "chat_model": CHAT_MODEL}

@app.post("/api/login")
def login(req: LoginReq):
    if not hmac.compare_digest(req.code.strip(), ACCESS_CODE):
        raise HTTPException(401, "通關密碼不正確")
    resp = JSONResponse({"ok": True})
    resp.set_cookie("rag_auth", _token(), httponly=True, samesite="lax", max_age=7 * 24 * 3600)
    return resp

@app.get("/api/me")
def me(request: Request):
    return {"authed": _authed(request)}

async def _nvidia(path: str, payload: dict) -> dict:
    key = os.environ.get("NVIDIA_API_KEY", "").strip()
    if not key:
        raise HTTPException(500, "伺服器未設定 NVIDIA_API_KEY")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(240.0, connect=15.0)) as client:
            resp = await client.post(f"{NVIDIA_BASE}{path}", json=payload,
                                     headers={"Authorization": f"Bearer {key}"})
    except httpx.TimeoutException:
        raise HTTPException(504, "NVIDIA 模型回應逾時（免費額度尖峰排隊），請稍後再試")
    if resp.status_code != 200:
        raise HTTPException(502, f"NVIDIA API 錯誤 {resp.status_code}：{resp.text[:200]}")
    return resp.json()

@app.post("/api/ask")
async def ask(req: AskReq, request: Request):
    if not _authed(request):
        raise HTTPException(401, "請先輸入通關密碼")
    if not _rate_ok(request.client.host if request.client else "?"):
        raise HTTPException(429, "查詢太頻繁，請一分鐘後再試")
    q = req.question.strip()
    if not q:
        raise HTTPException(422, "請輸入問題")

    emb = await _nvidia("/embeddings", {"model": EMBED_MODEL, "input": [q], "input_type": "query"})
    qv = np.array(emb["data"][0]["embedding"], dtype=np.float32)
    qv = qv / (np.linalg.norm(qv) + 1e-9)
    scores = VECS @ qv
    top = np.argsort(-scores)[:TOP_K]
    hits = [{"source": SOURCES[i][0], "category": SOURCES[i][1], "title": SOURCES[i][2],
             "text": SOURCES[i][3], "score": round(float(scores[i]), 4)} for i in top]

    context = "\n\n".join(f"[{n+1}]（{h['category']}｜{h['title']}）\n{h['text']}" for n, h in enumerate(hits))
    system = (
        "你是中醫知識庫查詢助理。只能根據下方提供的知識庫段落回答，不可憑空補充段落外的醫學內容；"
        "段落不足以回答時，明說知識庫未涵蓋。回答用繁體中文，條理分明，"
        "並在引用處標註段落編號如 [1][2]。涉及具體病患診斷或用藥劑量時，提醒須由中醫師臨床判斷。"
    )
    chat = await _nvidia("/chat/completions", {
        "model": CHAT_MODEL,
        "messages": [{"role": "system", "content": system},
                     {"role": "user", "content": f"知識庫段落：\n{context}\n\n問題：{q}"}],
        "temperature": 0.2,
        "max_tokens": 4096,
        "chat_template_kwargs": {"enable_thinking": False},
    })
    answer = chat["choices"][0]["message"]["content"]
    return {"answer": answer, "sources": hits, "model": CHAT_MODEL}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
