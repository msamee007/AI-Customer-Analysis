/**
 * SentiScope — Client-side application logic
 * Handles form submission, SSE progress, Chart.js rendering, table sorting & modals.
 */

// ─── State ──────────────────────────────────────────────────────────────────
let currentJobId = null;
let allResults = [];
let sortKey = null;
let sortAsc = true;
let chartInstances = {};

// ─── DOM Elements ───────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);

const urlTextarea     = $("urlTextarea");
const fileInput       = $("fileInput");
const dropZone        = $("dropZone");
const fileInfo        = $("fileInfo");
const analyzeBtn      = $("analyzeBtn");
const urlCount        = $("urlCount");
const progressSection = $("progressSection");
const progressBar     = $("progressBar");
const progressCount   = $("progressCount");
const progressLog     = $("progressLog");
const resultsSection  = $("resultsSection");
const tableSearch     = $("tableSearch");
const resultsBody     = $("resultsTableBody");
const downloadBtn     = $("downloadBtn");
const modalOverlay    = $("modalOverlay");

// ─── Tabs ───────────────────────────────────────────────────────────────────
let activeTab = "urls";

document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        activeTab = btn.dataset.tab;

        document.querySelectorAll(".tab-content").forEach((tc) => tc.classList.remove("active"));
        const map = { urls: "tabContentUrls", upload: "tabContentUpload", default: "tabContentDefault", text: "tabContentText" };
        $(map[activeTab]).classList.add("active");
        updateUrlCount();
    });
});

// ─── URL Count ──────────────────────────────────────────────────────────────
function updateUrlCount() {
    if (activeTab === "urls") {
        const lines = urlTextarea.value.split("\n").filter((l) => l.trim());
        urlCount.textContent = lines.length ? `${lines.length} URL${lines.length > 1 ? "s" : ""} ready` : "";
    } else if (activeTab === "upload") {
        urlCount.textContent = fileInput.files.length ? "Excel file ready" : "";
    } else if (activeTab === "text") {
        const charCount = $('textTextarea').value.trim().length;
        urlCount.textContent = charCount > 0 ? `${charCount} characters` : "";
    } else {
        urlCount.textContent = "Input.xlsx selected";
    }
}

urlTextarea.addEventListener("input", updateUrlCount);
$("textTextarea").addEventListener("input", updateUrlCount);

// ─── Drag & Drop ────────────────────────────────────────────────────────────
dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("dragover");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
    if (e.dataTransfer.files.length) {
        fileInput.files = e.dataTransfer.files;
        showFileInfo(e.dataTransfer.files[0]);
    }
});
fileInput.addEventListener("change", () => {
    if (fileInput.files.length) showFileInfo(fileInput.files[0]);
    updateUrlCount();
});

function showFileInfo(file) {
    fileInfo.textContent = `📎 ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
    fileInfo.classList.add("visible");
    updateUrlCount();
}

// ─── Analyze ────────────────────────────────────────────────────────────────
analyzeBtn.addEventListener("click", startAnalysis);

async function startAnalysis() {
    analyzeBtn.disabled = true;
    analyzeBtn.classList.add("loading");

    // Reset
    allResults = [];
    progressLog.innerHTML = "";
    progressBar.style.width = "0%";
    resultsSection.classList.remove("visible");
    progressSection.classList.add("visible");

    try {
        let response;

        if (activeTab === "default") {
            response = await fetch("/api/analyze-excel", { method: "POST" });
        } else if (activeTab === "upload" && fileInput.files.length) {
            const formData = new FormData();
            formData.append("file", fileInput.files[0]);
            response = await fetch("/api/analyze", { method: "POST", body: formData });
        } else if (activeTab === "urls") {
            const text = urlTextarea.value.trim();
            if (!text) {
                alert("Please enter at least one URL.");
                resetBtn();
                return;
            }
            const formData = new FormData();
            formData.append("urls", text);
            response = await fetch("/api/analyze", { method: "POST", body: formData });
        } else if (activeTab === "text") {
            const text = $("textTextarea").value.trim();
            if (!text) {
                alert("Please enter some text.");
                resetBtn();
                return;
            }
            const formData = new FormData();
            formData.append("raw_text", text);
            response = await fetch("/api/analyze", { method: "POST", body: formData });
        } else {
            alert("Please provide URLs or upload an Excel file.");
            resetBtn();
            return;
        }

        if (!response.ok) {
            const err = await response.json();
            alert(err.detail || "Failed to start analysis");
            resetBtn();
            return;
        }

        const data = await response.json();
        currentJobId = data.job_id;
        progressCount.textContent = `0 / ${data.total}`;

        // Connect to SSE
        listenProgress(data.job_id, data.total);
    } catch (e) {
        alert("Network error: " + e.message);
        resetBtn();
    }
}

function resetBtn() {
    analyzeBtn.disabled = false;
    analyzeBtn.classList.remove("loading");
}

// ─── SSE Progress ───────────────────────────────────────────────────────────
function listenProgress(jobId, total) {
    const evtSource = new EventSource(`/api/progress/${jobId}`);

    evtSource.onmessage = (event) => {
        const data = JSON.parse(event.data);

        if (data.type === "heartbeat") return;

        if (data.type === "progress") {
            const pct = Math.round((data.completed / total) * 100);
            progressBar.style.width = pct + "%";
            progressCount.textContent = `${data.completed} / ${total}`;

            const result = data.result;
            allResults.push(result);

            const item = document.createElement("div");
            item.className = `progress-log__item progress-log__item--${result.error ? "error" : "success"}`;
            const icon = result.error ? "✗" : "✓";
            const label = result.title || result.url;
            item.innerHTML = `<span>${icon}</span><span class="progress-log__url" title="${result.url}">${label}</span>`;
            progressLog.prepend(item);
        }

        if (data.type === "done") {
            evtSource.close();
            resetBtn();
            renderDashboard();
        }
    };

    evtSource.onerror = () => {
        evtSource.close();
        resetBtn();
        if (allResults.length) renderDashboard();
    };
}

// ─── Dashboard Rendering ────────────────────────────────────────────────────
function renderDashboard() {
    const successful = allResults.filter((r) => !r.error);
    if (!successful.length) {
        resultsSection.classList.add("visible");
        $("statTotal").textContent = "0";
        $("statTotalDetail").textContent = `${allResults.length} failed`;
        return;
    }

    resultsSection.classList.add("visible");

    // Stats
    const avg = (arr, key) => arr.reduce((s, r) => s + (r[key] || 0), 0) / arr.length;
    const avgPolarity = avg(successful, "polarity_score");
    const avgSubjectivity = avg(successful, "subjectivity_score");
    const avgFog = avg(successful, "fog_index");
    const failCount = allResults.length - successful.length;

    $("statTotal").textContent = successful.length;
    $("statTotalDetail").textContent = failCount ? `${failCount} failed` : "All succeeded";
    $("statPolarity").textContent = avgPolarity.toFixed(3);
    $("statPolarityDetail").textContent = avgPolarity >= 0.05 ? "Overall Positive" : avgPolarity <= -0.05 ? "Overall Negative" : "Neutral";
    $("statSubjectivity").textContent = avgSubjectivity.toFixed(3);
    $("statSubjectivityDetail").textContent = avgSubjectivity > 0.5 ? "Highly Subjective" : "Fairly Objective";
    $("statFog").textContent = avgFog.toFixed(2);
    $("statFogDetail").textContent = avgFog > 12 ? "Hard to read" : avgFog > 8 ? "Moderate" : "Easy to read";

    renderCharts(successful);
    renderTable(successful);

    // Scroll into view
    resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

// ─── Charts ─────────────────────────────────────────────────────────────────
function renderCharts(data) {
    // Destroy old charts
    Object.values(chartInstances).forEach((c) => c.destroy());
    chartInstances = {};

    const chartDefaults = {
        responsive: true,
        maintainAspectRatio: true,
        plugins: {
            legend: {
                labels: { color: "#8892a8", font: { family: "'Inter', sans-serif", size: 11 } },
            },
        },
    };

    // 1. Sentiment Breakdown (Doughnut)
    const posTotal = data.reduce((s, r) => s + r.positive_score, 0);
    const negTotal = data.reduce((s, r) => s + r.negative_score, 0);
    const neutralTotal = data.reduce((s, r) => s + (r.word_count - r.positive_score - r.negative_score), 0);

    chartInstances.sentiment = new Chart($("sentimentChart"), {
        type: "doughnut",
        data: {
            labels: ["Positive", "Negative", "Neutral"],
            datasets: [{
                data: [posTotal, negTotal, Math.max(neutralTotal, 0)],
                backgroundColor: ["rgba(0, 230, 138, 0.7)", "rgba(255, 107, 107, 0.7)", "rgba(136, 146, 168, 0.35)"],
                borderColor: ["rgba(0, 230, 138, 1)", "rgba(255, 107, 107, 1)", "rgba(136, 146, 168, 0.5)"],
                borderWidth: 1,
                hoverOffset: 8,
            }],
        },
        options: {
            ...chartDefaults,
            cutout: "65%",
            plugins: {
                ...chartDefaults.plugins,
                tooltip: {
                    callbacks: {
                        label: (ctx) => ` ${ctx.label}: ${ctx.raw.toLocaleString()} words`,
                    },
                },
            },
        },
    });

    // 2. Polarity Distribution (Bar)
    const polarityBuckets = { "Very Negative": 0, Negative: 0, Neutral: 0, Positive: 0, "Very Positive": 0 };
    data.forEach((r) => {
        const p = r.polarity_score;
        if (p <= -0.3) polarityBuckets["Very Negative"]++;
        else if (p <= -0.05) polarityBuckets["Negative"]++;
        else if (p < 0.05) polarityBuckets["Neutral"]++;
        else if (p < 0.3) polarityBuckets["Positive"]++;
        else polarityBuckets["Very Positive"]++;
    });

    chartInstances.polarity = new Chart($("polarityChart"), {
        type: "bar",
        data: {
            labels: Object.keys(polarityBuckets),
            datasets: [{
                label: "URLs",
                data: Object.values(polarityBuckets),
                backgroundColor: [
                    "rgba(255, 107, 107, 0.65)",
                    "rgba(255, 169, 77, 0.65)",
                    "rgba(136, 146, 168, 0.4)",
                    "rgba(0, 210, 255, 0.55)",
                    "rgba(0, 230, 138, 0.65)",
                ],
                borderRadius: 6,
                borderSkipped: false,
            }],
        },
        options: {
            ...chartDefaults,
            scales: {
                x: { ticks: { color: "#505a72", font: { size: 10 } }, grid: { display: false } },
                y: { ticks: { color: "#505a72", stepSize: 1 }, grid: { color: "rgba(255,255,255,0.04)" } },
            },
            plugins: { ...chartDefaults.plugins, legend: { display: false } },
        },
    });

    // 3. Readability Radar
    const avgMetric = (key) => (data.reduce((s, r) => s + (r[key] || 0), 0) / data.length).toFixed(2);
    chartInstances.readability = new Chart($("readabilityChart"), {
        type: "radar",
        data: {
            labels: ["FOG Index", "Avg Sentence Len", "Complex Words %", "Syllables/Word", "Avg Word Len"],
            datasets: [{
                label: "Average",
                data: [
                    avgMetric("fog_index"),
                    avgMetric("avg_sentence_length"),
                    (parseFloat(avgMetric("percentage_complex_words")) * 100).toFixed(1),
                    avgMetric("syllable_per_word"),
                    avgMetric("avg_word_length"),
                ],
                backgroundColor: "rgba(123, 47, 247, 0.15)",
                borderColor: "rgba(123, 47, 247, 0.7)",
                pointBackgroundColor: "rgba(123, 47, 247, 1)",
                pointBorderColor: "#0c1020",
                pointRadius: 4,
                borderWidth: 2,
            }],
        },
        options: {
            ...chartDefaults,
            scales: {
                r: {
                    angleLines: { color: "rgba(255,255,255,0.06)" },
                    grid: { color: "rgba(255,255,255,0.06)" },
                    pointLabels: { color: "#8892a8", font: { size: 10 } },
                    ticks: { display: false },
                },
            },
        },
    });

    // 4. Word Count Distribution (horizontal bar, top 15)
    const sorted = [...data].sort((a, b) => b.word_count - a.word_count).slice(0, 15);
    chartInstances.wordCount = new Chart($("wordCountChart"), {
        type: "bar",
        data: {
            labels: sorted.map((r) => truncate(r.title || r.url, 30)),
            datasets: [{
                label: "Words",
                data: sorted.map((r) => r.word_count),
                backgroundColor: "rgba(0, 210, 255, 0.45)",
                borderRadius: 4,
                borderSkipped: false,
            }],
        },
        options: {
            ...chartDefaults,
            indexAxis: "y",
            scales: {
                x: { ticks: { color: "#505a72" }, grid: { color: "rgba(255,255,255,0.04)" } },
                y: { ticks: { color: "#8892a8", font: { size: 10 } }, grid: { display: false } },
            },
            plugins: { ...chartDefaults.plugins, legend: { display: false } },
        },
    });
}

function truncate(str, len) {
    return str.length > len ? str.slice(0, len) + "…" : str;
}

// ─── Results Table ──────────────────────────────────────────────────────────
function renderTable(data) {
    if (!data) data = allResults.filter((r) => !r.error);
    const query = tableSearch.value.toLowerCase();
    let filtered = data;
    if (query) {
        filtered = data.filter(
            (r) => (r.title || "").toLowerCase().includes(query) || r.url.toLowerCase().includes(query)
        );
    }

    if (sortKey) {
        filtered.sort((a, b) => {
            const va = a[sortKey] ?? 0;
            const vb = b[sortKey] ?? 0;
            if (typeof va === "string") return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
            return sortAsc ? va - vb : vb - va;
        });
    }

    resultsBody.innerHTML = filtered
        .map((r, i) => {
            const pol = r.polarity_score;
            const cls = pol >= 0.05 ? "positive" : pol <= -0.05 ? "negative" : "neutral";
            return `<tr data-idx="${allResults.indexOf(r)}">
                <td title="${r.url}">${truncate(r.title || r.url, 50)}</td>
                <td><span class="polarity-badge polarity-badge--${cls}">${pol >= 0 ? "+" : ""}${pol.toFixed(3)}</span></td>
                <td>${r.subjectivity_score.toFixed(3)}</td>
                <td style="color: var(--success)">${r.positive_score}</td>
                <td style="color: var(--error)">${r.negative_score}</td>
                <td>${r.fog_index}</td>
                <td>${r.word_count.toLocaleString()}</td>
            </tr>`;
        })
        .join("");
}

tableSearch.addEventListener("input", () => renderTable());

// Table sorting
document.querySelectorAll(".results-table th[data-key]").forEach((th) => {
    th.addEventListener("click", () => {
        const key = th.dataset.key;
        if (sortKey === key) {
            sortAsc = !sortAsc;
        } else {
            sortKey = key;
            sortAsc = true;
        }
        document.querySelectorAll(".results-table th").forEach((h) => h.classList.remove("sorted"));
        th.classList.add("sorted");
        th.querySelector(".sort-icon").textContent = sortAsc ? "↑" : "↓";
        renderTable();
    });
});

// Row click → modal
resultsBody.addEventListener("click", (e) => {
    const row = e.target.closest("tr");
    if (!row) return;
    const idx = parseInt(row.dataset.idx, 10);
    const r = allResults[idx];
    if (!r || r.error) return;
    showModal(r);
});

// ─── Modal ──────────────────────────────────────────────────────────────────
function showModal(r) {
    $("modalTitle").textContent = r.title || "Untitled";
    $("modalUrl").textContent = r.url;
    $("modalPreview").textContent = r.text_preview || "No preview available.";

    const metrics = [
        { label: "Positive Score", value: r.positive_score, color: "var(--success)" },
        { label: "Negative Score", value: r.negative_score, color: "var(--error)" },
        { label: "Polarity", value: (r.polarity_score >= 0 ? "+" : "") + r.polarity_score.toFixed(4) },
        { label: "Subjectivity", value: r.subjectivity_score.toFixed(4) },
        { label: "FOG Index", value: r.fog_index },
        { label: "Avg Sentence Length", value: r.avg_sentence_length },
        { label: "Complex Words %", value: (r.percentage_complex_words * 100).toFixed(2) + "%" },
        { label: "Word Count", value: r.word_count.toLocaleString() },
        { label: "Syllables/Word", value: r.syllable_per_word },
        { label: "Personal Pronouns", value: r.personal_pronouns },
        { label: "Avg Word Length", value: r.avg_word_length },
        { label: "Complex Word Count", value: r.complex_word_count },
    ];

    $("modalMetrics").innerHTML = metrics
        .map(
            (m) =>
                `<div class="modal__metric">
                    <div class="modal__metric-label">${m.label}</div>
                    <div class="modal__metric-value" ${m.color ? `style="color:${m.color}"` : ""}>${m.value}</div>
                </div>`
        )
        .join("");

    // AI Summary
    const aiSection = $("modalAiSection");
    if (r.ai_summary) {
        $("modalAiSummary").textContent = r.ai_summary;
        aiSection.style.display = "block";
    } else {
        aiSection.style.display = "none";
    }

    modalOverlay.classList.add("visible");
}

$("modalClose").addEventListener("click", () => modalOverlay.classList.remove("visible"));
modalOverlay.addEventListener("click", (e) => {
    if (e.target === modalOverlay) modalOverlay.classList.remove("visible");
});
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") modalOverlay.classList.remove("visible");
});

// ─── Download ───────────────────────────────────────────────────────────────
downloadBtn.addEventListener("click", () => {
    if (!currentJobId) return;
    window.open(`/api/download/${currentJobId}`, "_blank");
});
