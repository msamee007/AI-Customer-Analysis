"""
SentiScope — FastAPI backend for Web Scraping & Sentiment Analysis.
Features:
  - Async web scraping with aiohttp (fast, concurrent)
  - NLTK-based text metrics (sentiment, readability, linguistics)
  - Google Gemini LLM for AI-powered sentiment summaries
  - SSE real-time progress streaming
"""

import os
import uuid
import asyncio
import re
import json
import ssl
import logging
from typing import Optional
from pathlib import Path

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("sentiscope")

import aiohttp
from bs4 import BeautifulSoup
import pandas as pd
import nltk
from nltk.tokenize import word_tokenize, sent_tokenize
from dotenv import load_dotenv

from fastapi import FastAPI, UploadFile, File, HTTPException, Form
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from sse_starlette.sse import EventSourceResponse

# ---------------------------------------------------------------------------
# Environment & NLTK
# ---------------------------------------------------------------------------
load_dotenv()
nltk.download("punkt", quiet=True)
nltk.download("punkt_tab", quiet=True)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent
STOPWORDS_DIR = BASE_DIR / "StopWords" / "StopWords"
POSITIVE_WORDS_FILE = BASE_DIR / "MasterDictionary" / "MasterDictionary" / "positive-words.txt"
NEGATIVE_WORDS_FILE = BASE_DIR / "MasterDictionary" / "MasterDictionary" / "negative-words.txt"
INPUT_XLSX = BASE_DIR / "Input.xlsx"
OUTPUT_DIR = BASE_DIR / "output"
OUTPUT_DIR.mkdir(exist_ok=True)

# ---------------------------------------------------------------------------
# Load dictionaries once
# ---------------------------------------------------------------------------
stop_words: set[str] = set()
for fname in os.listdir(STOPWORDS_DIR):
    if fname.endswith(".txt"):
        with open(STOPWORDS_DIR / fname, encoding="ISO-8859-1") as fh:
            stop_words.update(line.strip().lower() for line in fh)

positive_words: set[str] = set(
    line.strip().lower()
    for line in open(POSITIVE_WORDS_FILE, encoding="ISO-8859-1")
    if line.strip()
)
negative_words: set[str] = set(
    line.strip().lower()
    for line in open(NEGATIVE_WORDS_FILE, encoding="ISO-8859-1")
    if line.strip()
)

# ---------------------------------------------------------------------------
# Text extraction
# ---------------------------------------------------------------------------
def extract_text_and_headings(html_content: bytes) -> tuple[str, list[str]]:
    soup = BeautifulSoup(html_content, "html.parser")
    for tag in soup(["header", "footer", "img", "iframe", "media", "script", "style", "nav"]):
        tag.extract()
    text = " ".join(p.get_text() for p in soup.find_all("p"))
    headings = [h.get_text().strip() for h in soup.find_all(["h1", "h2", "h3", "h4", "h5", "h6"])]
    return text, headings


# ---------------------------------------------------------------------------
# Async scraping with aiohttp (FAST)
# ---------------------------------------------------------------------------
async def scrape_url_async(session: aiohttp.ClientSession, url: str) -> tuple[Optional[str], Optional[list[str]]]:
    try:
        async with session.get(url, timeout=aiohttp.ClientTimeout(total=15)) as resp:
            logger.info(f"Scraping {url} -> {resp.status}")
            if resp.status == 200:
                content = await resp.read()
                return extract_text_and_headings(content)
            else:
                logger.warning(f"Non-200 status {resp.status} for {url}")
    except Exception as e:
        logger.error(f"Scrape error for {url}: {e}")
    return None, None


# ---------------------------------------------------------------------------
# NLP Metrics (CPU-bound, run in thread pool)
# ---------------------------------------------------------------------------
def calculate_sentiment(text: str):
    words = word_tokenize(text.lower())
    cleaned = [w for w in words if w.isalnum() and w not in stop_words]
    pos = sum(1 for w in cleaned if w in positive_words)
    neg = sum(1 for w in cleaned if w in negative_words)
    polarity = (pos - neg) / ((pos + neg) + 0.000001)
    subjectivity = (pos + neg) / (len(cleaned) + 0.000001)
    return pos, neg, round(polarity, 4), round(subjectivity, 4)


def calculate_readability(text: str):
    words = word_tokenize(text)
    sentences = sent_tokenize(text)
    n_words = max(len(words), 1)
    n_sents = max(len(sentences), 1)
    avg_sent_len = round(n_words / n_sents)
    complex_count = sum(1 for w in words if len(w) > 2 and w.isalnum() and w.lower() not in stop_words)
    pct_complex = round(complex_count / n_words, 4)
    fog = round(0.4 * (avg_sent_len + pct_complex), 4)
    return avg_sent_len, pct_complex, fog, avg_sent_len, complex_count


def calculate_syllable_per_word(text: str) -> float:
    words = word_tokenize(text)
    total = 0
    for word in words:
        word = re.sub(r"[.,!?]", "", word)
        if len(word) > 2 and word.isalnum() and word.lower() not in stop_words:
            syllables = 0
            prev = None
            for ch in word:
                if ch in "aeiouAEIOU" and (prev is None or prev not in "aeiouAEIOU"):
                    syllables += 1
                prev = ch
            if word.endswith("e"):
                syllables -= 1
            total += max(syllables, 1)
    return round(total / max(len(words), 1), 4)


def calculate_personal_pronouns(text: str) -> int:
    return len(re.findall(r"\b(I|we|my|ours|us)\b", text))


def calculate_avg_word_length(text: str) -> float:
    words = word_tokenize(text)
    if not words:
        return 0
    return round(sum(len(w) for w in words) / len(words), 4)


def compute_metrics(text: str) -> dict:
    """Compute all NLP metrics for a text string."""
    pos, neg, polarity, subjectivity = calculate_sentiment(text)
    avg_sent, pct_complex, fog, avg_wps, complex_count = calculate_readability(text)
    word_count = len(word_tokenize(text))
    syllable_pw = calculate_syllable_per_word(text)
    pronouns = calculate_personal_pronouns(text)
    avg_wl = calculate_avg_word_length(text)
    return {
        "positive_score": pos,
        "negative_score": neg,
        "polarity_score": polarity,
        "subjectivity_score": subjectivity,
        "avg_sentence_length": avg_sent,
        "percentage_complex_words": pct_complex,
        "fog_index": fog,
        "avg_words_per_sentence": avg_wps,
        "complex_word_count": complex_count,
        "word_count": word_count,
        "syllable_per_word": syllable_pw,
        "personal_pronouns": pronouns,
        "avg_word_length": avg_wl,
    }


# ---------------------------------------------------------------------------
# Gemini LLM for AI summary
# ---------------------------------------------------------------------------
async def get_gemini_summary(session: aiohttp.ClientSession, text: str, title: str) -> str:
    """Call Gemini to produce a brief AI sentiment summary."""
    if not GEMINI_API_KEY or GEMINI_API_KEY == "YOUR_API_KEY_HERE":
        return ""

    # Truncate text to ~2000 chars for speed
    snippet = text[:2000]
    prompt = (
        f"Analyze the sentiment of this article titled \"{title}\". "
        f"Provide a 2-3 sentence summary covering: overall sentiment (positive/negative/neutral), "
        f"key themes, and emotional tone. Be concise.\n\n"
        f"Article text:\n{snippet}"
    )

    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={GEMINI_API_KEY}"
    payload = {"contents": [{"parts": [{"text": prompt}]}]}

    try:
        async with session.post(url, json=payload, timeout=aiohttp.ClientTimeout(total=15)) as resp:
            if resp.status == 200:
                data = await resp.json()
                return data["candidates"][0]["content"]["parts"][0]["text"]
    except Exception:
        pass
    return ""


# ---------------------------------------------------------------------------
# Full single-URL analysis (async)
# ---------------------------------------------------------------------------
async def analyze_single_url(session: aiohttp.ClientSession, url: str) -> dict:
    text, headings = await scrape_url_async(session, url.strip())
    if not text:
        return {"url": url, "error": True}

    title = headings[0] if headings else url
    # Run CPU-bound NLP in thread pool
    metrics = await asyncio.to_thread(compute_metrics, text)

    # Get Gemini AI summary (non-blocking)
    ai_summary = await get_gemini_summary(session, text, title)

    return {
        "url": url,
        "error": False,
        "title": title,
        **metrics,
        "text_preview": text[:300] + ("…" if len(text) > 300 else ""),
        "ai_summary": ai_summary,
    }


# ---------------------------------------------------------------------------
# Job store
# ---------------------------------------------------------------------------
jobs: dict[str, dict] = {}


# ---------------------------------------------------------------------------
# FastAPI
# ---------------------------------------------------------------------------
app = FastAPI(title="SentiScope")

static_dir = BASE_DIR / "static"
static_dir.mkdir(exist_ok=True)
app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")


@app.get("/")
async def serve_index():
    return FileResponse(str(static_dir / "index.html"))


@app.post("/api/analyze")
async def start_analysis(
    urls: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    raw_text: Optional[str] = Form(None),
):
    if raw_text:
        job_id = uuid.uuid4().hex[:12]
        jobs[job_id] = {
            "status": "running",
            "is_raw_text": True,
            "raw_text": raw_text.strip(),
            "total": 1,
            "completed": 0,
            "results": [],
            "events": asyncio.Queue(),
        }
        asyncio.create_task(_run_raw_text_analysis(job_id))
        return {"job_id": job_id, "total": 1}

    url_list: list[str] = []

    if file and file.filename:
        contents = await file.read()
        tmp_path = OUTPUT_DIR / f"upload_{uuid.uuid4().hex}.xlsx"
        tmp_path.write_bytes(contents)
        df = pd.read_excel(tmp_path)
        if "URL" in df.columns:
            url_list = df["URL"].dropna().astype(str).tolist()
        tmp_path.unlink(missing_ok=True)
    elif urls:
        url_list = [u.strip() for u in urls.split("\n") if u.strip()]

    if not url_list:
        raise HTTPException(400, "No URLs provided. Paste URLs or upload an Excel file.")

    job_id = uuid.uuid4().hex[:12]
    jobs[job_id] = {
        "status": "running",
        "urls": url_list,
        "total": len(url_list),
        "completed": 0,
        "results": [],
        "events": asyncio.Queue(),
    }

    asyncio.create_task(_run_analysis(job_id))
    return {"job_id": job_id, "total": len(url_list)}


@app.post("/api/analyze-excel")
async def analyze_default_excel():
    if not INPUT_XLSX.exists():
        raise HTTPException(404, "Input.xlsx not found")
    df = pd.read_excel(INPUT_XLSX)
    if "URL" not in df.columns:
        raise HTTPException(400, "Input.xlsx must have a 'URL' column")
    url_list = df["URL"].dropna().astype(str).tolist()

    job_id = uuid.uuid4().hex[:12]
    jobs[job_id] = {
        "status": "running",
        "urls": url_list,
        "total": len(url_list),
        "completed": 0,
        "results": [],
        "events": asyncio.Queue(),
    }
    asyncio.create_task(_run_analysis(job_id))
    return {"job_id": job_id, "total": len(url_list)}


async def _run_raw_text_analysis(job_id: str):
    """Process a single piece of raw text from the user."""
    job = jobs[job_id]
    text = job["raw_text"]

    metrics = await asyncio.to_thread(compute_metrics, text)

    ssl_ctx = ssl.create_default_context()
    ssl_ctx.check_hostname = False
    ssl_ctx.verify_mode = ssl.CERT_NONE

    async with aiohttp.ClientSession(connector=aiohttp.TCPConnector(ssl=ssl_ctx)) as session:
        ai_summary = await get_gemini_summary(session, text, "User Input Text")

    result = {
        "url": "User Text Input",
        "error": False,
        "title": "Raw Text Analysis",
        **metrics,
        "text_preview": text[:300] + ("…" if len(text) > 300 else ""),
        "ai_summary": ai_summary,
    }

    job["results"].append(result)
    job["completed"] = 1

    event = {
        "type": "progress",
        "completed": 1,
        "total": 1,
        "result": result,
    }
    await job["events"].put(json.dumps(event))

    job["status"] = "done"
    await job["events"].put(json.dumps({"type": "done"}))


async def _run_analysis(job_id: str):
    """Process URLs concurrently in batches for speed."""
    job = jobs[job_id]
    BATCH_SIZE = 5  # scrape 5 URLs at a time

    # Proper SSL context for HTTPS
    ssl_ctx = ssl.create_default_context()
    ssl_ctx.check_hostname = False
    ssl_ctx.verify_mode = ssl.CERT_NONE

    async with aiohttp.ClientSession(
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.5",
        },
        connector=aiohttp.TCPConnector(limit=10, ssl=ssl_ctx),
    ) as session:
        urls = job["urls"]
        for i in range(0, len(urls), BATCH_SIZE):
            batch = urls[i : i + BATCH_SIZE]
            # Launch batch concurrently
            tasks = [analyze_single_url(session, url) for url in batch]
            results = await asyncio.gather(*tasks, return_exceptions=True)

            for result in results:
                if isinstance(result, Exception):
                    result = {"url": "unknown", "error": True}
                job["results"].append(result)
                job["completed"] += 1

                event = {
                    "type": "progress",
                    "completed": job["completed"],
                    "total": job["total"],
                    "result": result,
                }
                await job["events"].put(json.dumps(event))

    job["status"] = "done"
    await job["events"].put(json.dumps({"type": "done"}))


@app.get("/api/progress/{job_id}")
async def stream_progress(job_id: str):
    if job_id not in jobs:
        raise HTTPException(404, "Job not found")

    async def event_generator():
        job = jobs[job_id]
        while True:
            try:
                data = await asyncio.wait_for(job["events"].get(), timeout=60)
                yield {"data": data}
                parsed = json.loads(data)
                if parsed.get("type") == "done":
                    break
            except asyncio.TimeoutError:
                yield {"data": json.dumps({"type": "heartbeat"})}

    return EventSourceResponse(event_generator())


@app.get("/api/results/{job_id}")
async def get_results(job_id: str):
    if job_id not in jobs:
        raise HTTPException(404, "Job not found")
    job = jobs[job_id]
    return {"status": job["status"], "results": job["results"]}


@app.get("/api/download/{job_id}")
async def download_results(job_id: str):
    if job_id not in jobs:
        raise HTTPException(404, "Job not found")

    job = jobs[job_id]
    results = [r for r in job["results"] if not r.get("error")]
    if not results:
        raise HTTPException(400, "No successful results to download")

    df = pd.DataFrame(results)
    col_map = {
        "url": "URL",
        "title": "TITLE",
        "positive_score": "POSITIVE SCORE",
        "negative_score": "NEGATIVE SCORE",
        "polarity_score": "POLARITY SCORE",
        "subjectivity_score": "SUBJECTIVITY SCORE",
        "avg_sentence_length": "AVG SENTENCE LENGTH",
        "percentage_complex_words": "PERCENTAGE OF COMPLEX WORDS",
        "fog_index": "FOG INDEX",
        "avg_words_per_sentence": "AVG NUMBER OF WORDS PER SENTENCE",
        "complex_word_count": "COMPLEX WORD COUNT",
        "word_count": "WORD COUNT",
        "syllable_per_word": "SYLLABLE PER WORD",
        "personal_pronouns": "PERSONAL PRONOUNS",
        "avg_word_length": "AVG WORD LENGTH",
        "ai_summary": "AI SUMMARY",
    }
    df = df.rename(columns=col_map)
    keep = [v for v in col_map.values() if v in df.columns]
    df = df[keep]

    out_path = OUTPUT_DIR / f"sentiscope_{job_id}.xlsx"
    df.to_excel(str(out_path), index=False)
    return FileResponse(str(out_path), filename="sentiscope_results.xlsx",
                        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)
