# SentiScope — Web Scraping & Sentiment Analysis Dashboard

SentiScope is a full-stack, AI-powered web application that scrapes articles from a list of URLs and performs in-depth sentiment analysis, readability scoring, and linguistic pattern extraction. Originally built as a Jupyter Notebook, it has been transformed into a blazingly fast asynchronous FastAPI backend paired with a premium, responsive glassmorphism frontend dashboard.

SentiScope now also integrates **Google Gemini** as its "AI Brain" to generate concise, intelligent summaries of the overall sentiment, key themes, and emotional tone for each scraped article.

---

## 🚀 Features

- **Concurrent Async Scraping:** Uses `aiohttp` to scrape multiple URLs simultaneously, making the analysis significantly faster than sequential processing.
- **Real-Time Progress Streaming:** Employs Server-Sent Events (SSE) to provide live updates to the frontend as each URL is processed.
- **Comprehensive NLP Metrics:** Calculates exact scores based on custom dictionaries, including:
  - Positive/Negative Scores, Polarity, Subjectivity
  - FOG Index, Average Sentence Length, Percentage of Complex Words
  - Syllable Count, Personal Pronouns, Average Word Length
- **AI Summary (Gemini Powered):** Uses the Gemini 2.0 Flash LLM to read the article and provide a 2-3 sentence intelligent summary of its emotional tone and content.
- **Premium Interactive Dashboard:** Features interactive Chart.js visualizations (donut, bar, radar charts), responsive data tables, and detailed modal views for each URL, all wrapped in a sleek dark-mode UI.
- **Excel Export:** Download the fully processed dataset as a beautifully formatted `.xlsx` file.

---

## 📁 Project Structure

Here is a breakdown of what each file and directory does:

### Backend & Core Logic
- **`app.py`**: The core FastAPI application. It handles the REST API endpoints, the asynchronous web scraping engine (`aiohttp`), text extraction (`BeautifulSoup`), NLP metric calculations (NLTK), and the integration with the Google Gemini API.
- **`requirements.txt`**: A list of all the Python dependencies required to run the application.
- **`.env`**: (Create this file if missing) Stores your private environment variables, specifically your `GEMINI_API_KEY`.
- **`Web_Scraping_and_Sentiment_Analysis.ipynb`**: The original data science Jupyter Notebook containing the prototype text analysis formulas.

### Frontend Dashboard
- **`static/index.html`**: The main HTML file for the single-page application dashboard.
- **`static/style.css`**: The premium styling for the dashboard, featuring glassmorphism effects, CSS grid layouts, and smooth micro-animations.
- **`static/app.js`**: The client-side JavaScript that handles form submissions, listens to the SSE progress stream, renders the Chart.js graphs, and manages the interactive data table and detail modals.

### Data & Resources
- **`MasterDictionary/`**: Contains `positive-words.txt` and `negative-words.txt` used as the baseline for the deterministic sentiment analysis algorithm.
- **`StopWords/`**: Contains several text files with common stop words (e.g., Dates, Names, Geographic) that are filtered out before analysis.
- **`Input.xlsx`**: A sample input file containing URLs you can use to test the application.
- **`output/`**: An automatically generated directory where your downloaded results (`.xlsx`) are temporarily saved by the server.

---

## 🛠️ How to Run Locally

### 1. Prerequisites
Ensure you have Python 3.9+ installed on your machine.

### 2. Install Dependencies
Open your terminal, navigate to the project directory, and run:
```bash
pip install -r requirements.txt
```

### 3. Set Up the "AI Brain" (Gemini Integration)
SentiScope uses Google Gemini to generate AI sentiment summaries.
1. Get an API key from Google AI Studio.
2. Open the `.env` file in the root of the project.
3. Replace the placeholder with your actual key:
```ini
GEMINI_API_KEY=your_actual_api_key_here
```
*(Note: If you don't provide an API key, the app will still work perfectly, but the "AI Summary" field in the results will remain blank).*

### 4. Start the Application
Run the FastAPI development server:
```bash
python app.py
```
*(The server will start on port 8000. It may take a few seconds the very first time as NLTK downloads required language tokenizers).*

### 5. Open the Dashboard
Open your web browser and navigate to:
**http://127.0.0.1:8000**

---

## 📖 How It Works & Usage Guide

1. **Provide URLs**: On the dashboard, you have three options:
   - **Paste URLs**: Manually paste a list of URLs (one per line).
   - **Upload Excel**: Drag and drop an Excel file containing a column named `URL`.
   - **Use Input.xlsx**: Automatically analyze the default bundled list.
2. **Analyze**: Click the **"🚀 Analyze"** button. 
3. **Live Progress**: The backend instantly kicks off concurrent requests. As soon as a URL's text is extracted and analyzed (both mathematically and via the Gemini LLM), the backend uses SSE to push that result to your screen, updating the progress bar and log in real-time.
4. **View Results Dashboard**: Once complete, the interface transitions to a rich dashboard showing overall averages, Sentiment Breakdown charts, Polarity Distributions, and a Readability Radar.
5. **Deep Dive**: Click on any row in the results table to open a detailed modal containing the AI Summary, a full breakdown of specific metrics for that article, and a text preview.
6. **Export Data**: Click the "⬇ Download Excel" button to get the finalized dataset, fully structured and ready for reporting.
