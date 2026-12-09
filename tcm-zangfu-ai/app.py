#!/usr/bin/env python3
"""AI 輔助中醫臟腑辨證系統

FastAPI 後端 + 單頁 HTML 前端，串接 NVIDIA NIM OpenAI 相容 API。
本系統為中醫學習與輔助決策工具，分析結果僅供參考，
不可替代執業中醫師之面診與處方。
"""
import os
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).parent

# 載入同目錄 .env（若存在），不覆寫已存在的環境變數
_env_file = BASE_DIR / ".env"
if _env_file.exists():
    for _line in _env_file.read_text(encoding="utf-8").splitlines():
        _line = _line.strip()
        if _line and not _line.startswith("#") and "=" in _line:
            _k, _v = _line.split("=", 1)
            os.environ.setdefault(_k.strip(), _v.strip().strip('"').strip("'"))

NVIDIA_BASE_URL = os.getenv("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1")
DEFAULT_MODEL = os.getenv("NVIDIA_MODEL", "nvidia/nemotron-3.5-lightning-30b-a3b")
ALLOWED_MODELS = {
    "nvidia/nemotron-3.5-lightning-30b-a3b",   # 快，日常首選
    "nvidia/nemotron-3-ultra-550b-a55b",       # 強，但免費 endpoint 常排隊
}

DISCLAIMER = "本系統為中醫學習與輔助決策工具，分析結果僅供參考，不可替代執業中醫師之面診與處方。"

SYSTEM_PROMPT = """你是一位資深中醫內科專家，精通《中醫診斷學》的臟腑辨證體系。
使用者會提供四診合參資料（主訴、十問歌勾選、舌象、脈象）。請嚴格依下列規則分析：

【辨證原則】
1. 以臟腑辨證為綱：先定病位（心、肝、脾、肺、腎、膽、胃、大腸、小腸、膀胱、三焦），再定病性（氣、血、陰、陽、津液的虛實與寒熱）。
2. 四診合參、舌脈互參：每一項判斷都必須能對應到使用者提供的具體症狀或舌脈證據；資料不足處明確標示「資料不足，待補問」，不得虛構未提供的症狀。
3. 主證與兼證分開：指出主要證型，兼證或次要病機另行說明，並評估信心度（高／中／低）與理由。
4. 鑑別診斷：列出 2 至 3 個需排除的相似證型，逐一說明支持與不支持的證據。
5. 若症狀提示急重症紅旗（如胸痛放射、呼吸困難、意識改變、大量出血、高熱不退等），必須在開頭提醒立即就醫，不得以中醫辨證延誤處置。
6. 不做西醫疾病確診，不開立個人化處方劑量；方劑僅列基礎方名、組成方向與隨證加減思路，並註明須由執業中醫師面診後決定。

【強制輸出結構】依序使用以下五個標題，標題文字不可增減：
【主要證型判斷】
寫明主要證型（如肝鬱脾虛證）、病位病性、信心度評估與一句話總綱。
【病機與鑑別分析】
逐條對應使用者輸入的症狀與舌脈，說明為何歸屬於此臟腑病變；再列需排除的相似證型與排除理由。
【治則治法】
如疏肝解鬱、健脾養血；分主次說明。
【參考方劑與加減思路】
僅供學術與臨床參考：列基礎方劑與組成方向、隨證加減方向，不給個人化劑量與療程。
【調護與衛教建議】
飲食宜忌、作息情志、穴位保健（穴位名稱與簡要按壓方式）。

全程使用繁體中文，條理分明，語氣專業克制。結尾加一行：「以上為學習與輔助決策參考，不可替代執業中醫師之面診與處方。」"""


class AnalyzeRequest(BaseModel):
    chief_complaint: str = Field(default="", max_length=4000)
    history: str = Field(default="", max_length=4000)
    age_sex: str = Field(default="", max_length=100)
    symptoms: dict[str, list[str]] = Field(default_factory=dict)
    tongue: list[str] = Field(default_factory=list)
    pulse: list[str] = Field(default_factory=list)
    extra_notes: str = Field(default="", max_length=2000)
    model: str = Field(default=DEFAULT_MODEL)


app = FastAPI(title="AI 輔助中醫臟腑辨證系統")


@app.get("/")
def index():
    return FileResponse(BASE_DIR / "index.html")


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "api_key_configured": bool(os.getenv("NVIDIA_API_KEY")),
        "default_model": DEFAULT_MODEL,
        "disclaimer": DISCLAIMER,
    }


def build_user_prompt(req: AnalyzeRequest) -> str:
    lines = ["請依四診合參資料進行臟腑辨證分析。", ""]
    if req.age_sex:
        lines.append(f"【基本資料】{req.age_sex}")
    lines.append(f"【主訴】{req.chief_complaint or '（未填）'}")
    if req.history:
        lines.append(f"【現病史】{req.history}")
    for group, items in req.symptoms.items():
        if items:
            lines.append(f"【{group}】{'、'.join(items)}")
    if req.tongue:
        lines.append(f"【舌象】{'、'.join(req.tongue)}")
    if req.pulse:
        lines.append(f"【脈象】{'、'.join(req.pulse)}")
    if req.extra_notes:
        lines.append(f"【補充說明】{req.extra_notes}")
    return "\n".join(lines)


@app.post("/api/analyze")
async def analyze(req: AnalyzeRequest):
    api_key = os.getenv("NVIDIA_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="尚未設定 NVIDIA_API_KEY。請複製 .env.example 為 .env 並填入 key 後重新啟動。",
        )
    if not req.chief_complaint.strip() and not any(req.symptoms.values()):
        raise HTTPException(status_code=422, detail="請至少填寫主訴或勾選一項症狀。")
    model = req.model if req.model in ALLOWED_MODELS else DEFAULT_MODEL

    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": build_user_prompt(req)},
        ],
        "temperature": 0.3,
        "max_tokens": 8192,
        # 關閉 Nemotron 思考模式，避免 reasoning 吃光 token 只剩思考過程
        "chat_template_kwargs": {"enable_thinking": False},
    }
    # 部分環境的 NO_PROXY 含 IPv6 寫法會讓 httpx 解析失敗，先濾掉括號項目
    for _var in ("NO_PROXY", "no_proxy"):
        if _var in os.environ:
            os.environ[_var] = ",".join(
                p for p in os.environ[_var].split(",") if "[" not in p
            )
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(240.0, connect=15.0)) as client:
            resp = await client.post(
                f"{NVIDIA_BASE_URL}/chat/completions",
                json=payload,
                headers={"Authorization": f"Bearer {api_key}"},
            )
    except httpx.TimeoutException:
        raise HTTPException(
            status_code=504,
            detail="NVIDIA 免費 endpoint 排隊逾時。請稍後重試，或改用 Lightning 快速模型。",
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"連線 NVIDIA API 失敗：{exc}")

    if resp.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail=f"NVIDIA API 回傳 {resp.status_code}：{resp.text[:300]}",
        )
    data = resp.json()
    message = data["choices"][0]["message"]
    content = message.get("content") or ""
    if not content.strip():
        raise HTTPException(status_code=502, detail="模型未回傳內容，請重試。")
    return JSONResponse(
        {
            "disclaimer": DISCLAIMER,
            "model": model,
            "analysis": content,
            "usage": data.get("usage"),
        }
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=int(os.getenv("PORT", "8000")))
