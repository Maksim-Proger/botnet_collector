import {
    clearExcludeSelection,
    getCheckedExcludeIds,
    riskLabel,
} from './feed_lists_api.js';

const container = document.getElementById("reputation-list");
const snapshotMeta = document.getElementById("snapshotMeta");
const paginationContainer = document.getElementById("pagination-container");

const btnRepFilter = document.getElementById("btnRepFilter");
const btnRepExport = document.getElementById("btnRepExport");
const btnRepSaveList = document.getElementById("btnRepSaveList");
const btnRepGeneral = document.getElementById("btnRepGeneral");
const btnRepRecalc = document.getElementById("btnRepRecalc");
const btnRepSettings = document.getElementById("btnRepSettings");

const repPreset = document.getElementById("repPreset");
const repExcludeLists = document.getElementById("repExcludeLists");
const recalcSpinner = document.getElementById("recalcSpinner");

const reputationFilterDialog =
    document.getElementById("reputationFilterDialog");
const reputationExportDialog =
    document.getElementById("reputationExportDialog");
const repSaveListDialog = document.getElementById("repSaveListDialog");
const settingsDialog = document.getElementById("settingsDialog");

const repScoreFrom = document.getElementById("repScoreFrom");
const repScoreTo = document.getElementById("repScoreTo");
const repIp = document.getElementById("repIp");
const repAsn = document.getElementById("repAsn");
const repAsnExclude = document.getElementById("repAsnExclude");
const repCountry = document.getElementById("repCountry");
const repCountryExclude = document.getElementById("repCountryExclude");

function formatDate(value) {
    if (!value) return "—";
    return value.split(".")[0].replace("T", " ");
}

function parseList(value) {
    return value.split(",").map(item => item.trim()).filter(Boolean);
}

export function collectFilters() {
    const filters = {};

    if (repScoreFrom.value !== "") {
        filters.score_from = parseFloat(repScoreFrom.value);
    }
    if (repScoreTo.value !== "") {
        filters.score_to = parseFloat(repScoreTo.value);
    }

    const ip = repIp.value.trim();
    if (ip) filters.ip = ip;

    const asn = parseList(repAsn.value)
        .map(Number)
        .filter(Number.isFinite);

    if (asn.length) {
        filters.asn = asn;
        filters.asn_exclude = repAsnExclude.checked;
    }

    const country = parseList(repCountry.value)
        .map(item => item.toUpperCase());

    if (country.length) {
        filters.country = country;
        filters.country_exclude = repCountryExclude.checked;
    }

    const excludeIds = getCheckedExcludeIds(repExcludeLists);
    if (excludeIds.length) filters.exclude_list_ids = excludeIds;

    return filters;
}

export function setFilterFields(filters) {
    repScoreFrom.value = filters.score_from ?? "";
    repScoreTo.value = filters.score_to ?? "";
    repIp.value = filters.ip || "";

    repAsn.value = (filters.asn || []).join(", ");
    repAsnExclude.checked = Boolean(filters.asn_exclude);

    repCountry.value = (filters.country || []).join(", ");
    repCountryExclude.checked = Boolean(filters.country_exclude);
}

export function resetFilterFields() {
    [repScoreFrom, repScoreTo, repIp, repAsn, repCountry].forEach(element => {
        element.value = "";
    });

    repAsnExclude.checked = false;
    repCountryExclude.checked = false;
    clearExcludeSelection(repExcludeLists);
}

export function updateFilterActive(filters) {
    btnRepFilter.classList.toggle(
        "is-active",
        Object.keys(filters).length > 0
    );
}

export function openFilterDialog() {
    reputationFilterDialog.showModal();
}

export function closeFilterDialog() {
    reputationFilterDialog.close();
}

export function renderCalcMeta(calc) {
    snapshotMeta.textContent =
        `Расчёт #${calc.id} | источник: ${calc.source} | `
        + `профиль: ${calc.profile || "все"} | `
        + `период с ${formatDate(calc.period_from)} `
        + `по ${formatDate(calc.period_to)} | `
        + `рассчитан ${formatDate(calc.finished_at)}`;
}

export function renderCalcMetaError(error) {
    snapshotMeta.textContent = `Ошибка: ${error.message}`;
}

export function renderSnapshotMeta(data) {
    snapshotMeta.textContent = data.length && data[0].computed_at
        ? `Снапшот от ${formatDate(data[0].computed_at)}`
        : "";
}

function renderGeo(row) {
    if (!row.country) {
        return `<span class="geo-cell geo-cell--unknown">неизвестно</span>`;
    }

    const city = row.city
        ? `<div class="geo-cell__city">${row.city}</div>`
        : "";

    return `
        <div class="geo-cell">
            <div class="geo-cell__country">${row.country}</div>
            ${city}
        </div>
    `;
}

function renderAsn(row) {
    if (!row.asn_number && !row.asn_org) {
        return `<span class="geo-cell--unknown">—</span>`;
    }

    const org = row.asn_org || "—";
    const num = row.asn_number ? `AS${row.asn_number}` : "";

    return `
        <div class="asn-cell">
            <div class="asn-cell__org" title="${org}">${org}</div>
            <div class="asn-cell__num">${num}</div>
        </div>
    `;
}

function renderScore(row) {
    const pct = Math.max(0, Math.min(100, row.score));

    return `
        <div class="score-cell">
            <span class="score-cell__value">${row.score.toFixed(1)}</span>
            <div class="score-cell__bar">
                <div class="score-cell__fill" style="width:${pct}%"></div>
            </div>
        </div>
    `;
}

function renderRisk(level) {
    const known = ["suspicious", "bad", "high", "critical"];
    const className = known.includes(level)
        ? `risk--${level}`
        : "risk--suspicious";

    return `<span class="risk ${className}">${riskLabel(level)}</span>`;
}

function renderDetails(row, calcId) {
    const items = [
        ["Всего событий", row.events_count],
        ["Макс. за 5 мин", row.max_5m_events],
        ["Макс. за час", row.max_hour_events],
        ["Активных 5-мин окон", row.active_5m_windows],
        ["Активных часов", row.active_hours],
        ["Активных дней", row.active_days],
    ];

    if (!calcId) items.push(["Источников", row.sources_count]);

    items.push(["Впервые замечен", formatDate(row.first_seen)]);
    items.push(["Базовый score", row.base_score]);
    items.push(["Гео-надбавка", row.geo_bonus]);
    items.push(["Категория страны", row.geo_category || null]);

    const cells = items.map(([label, value]) => `
        <div class="details-grid__item">
            <span class="details-grid__label">${label}</span>
            <span class="details-grid__value">${value ?? "—"}</span>
        </div>
    `).join("");

    return `<div class="details-grid">${cells}</div>`;
}

export function renderTable(data, calcId) {
    if (!data || !data.length) {
        container.innerHTML =
            "<p style='padding:20px'>Данные отсутствуют</p>";
        return;
    }

    let html = `
        <table>
            <thead>
                <tr>
                    <th>IP-адрес</th>
                    <th>Score</th>
                    <th>Риск</th>
                    <th>Гео</th>
                    <th>ASN</th>
                    ${calcId ? "" : "<th>Источников</th>"}
                    <th>Последнее событие</th>
                </tr>
            </thead>
            <tbody>
    `;

    data.forEach((row, index) => {
        html += `
            <tr class="clickable" data-idx="${index}">
                <td>${row.ip_address}</td>
                <td>${renderScore(row)}</td>
                <td>${renderRisk(row.risk_level)}</td>
                <td>${renderGeo(row)}</td>
                <td>${renderAsn(row)}</td>
                ${calcId ? "" : `<td>${row.sources_count}</td>`}
                <td>${formatDate(row.last_seen)}</td>
            </tr>
            <tr class="row-details is-hidden" data-details-for="${index}">
                <td colspan="${calcId ? 6 : 7}">
                    ${renderDetails(row, calcId)}
                </td>
            </tr>
        `;
    });

    html += "</tbody></table>";
    container.innerHTML = html;

    container.querySelectorAll("tr.clickable").forEach(row => {
        row.addEventListener("click", () => {
            const details = container.querySelector(
                `tr[data-details-for="${row.dataset.idx}"]`
            );

            row.classList.toggle("expanded");
            details.classList.toggle("is-hidden");
        });
    });
}

export function renderPagination(page, totalPages, onPage) {
    paginationContainer.innerHTML = "";

    if (totalPages <= 1) return;

    const pagination = document.createElement("div");
    pagination.className = "pagination";
    pagination.innerHTML = `
        <button id="btnPrevPage" ${page <= 1 ? "disabled" : ""}>
            ← Назад
        </button>
        <span>Страница ${page} из ${totalPages}</span>
        <button id="btnNextPage" ${page >= totalPages ? "disabled" : ""}>
            Вперёд →
        </button>
    `;

    paginationContainer.appendChild(pagination);

    pagination.querySelector("#btnPrevPage")?.addEventListener(
        "click",
        () => {
            if (page > 1) onPage(page - 1);
        }
    );

    pagination.querySelector("#btnNextPage")?.addEventListener(
        "click",
        () => {
            if (page < totalPages) onPage(page + 1);
        }
    );
}

export function showLoading() {
    container.innerHTML = "<p style='padding:20px'>Загрузка...</p>";
    paginationContainer.innerHTML = "";
}

export function renderLoadError(error, calcId) {
    container.innerHTML =
        `<p style='padding:20px; color:var(--color-danger)'>`
        + `Ошибка: ${error.message}</p>`;

    if (!calcId) snapshotMeta.textContent = "";
}

export function setActionsVisible(visible) {
    btnRepExport.classList.toggle("is-hidden", !visible);
    btnRepSaveList.classList.toggle("is-hidden", !visible);
}

export function scrollToTop() {
    const dataScreen = document.querySelector(".data-screen");
    if (dataScreen) dataScreen.scrollTop = 0;
}

export function openExportDialog() {
    reputationExportDialog.showModal();
}

export function closeExportDialog() {
    reputationExportDialog.close();
}

export function getExportOptions() {
    return {
        onlyIp: document.getElementById("repExportOnlyIP").checked,
        format: document.querySelector(
            'input[name="repExportFormat"]:checked'
        ).value,
    };
}

export function setExportBusy(busy) {
    const button = document.getElementById("btnConfirmRepExport");
    button.disabled = busy;
    button.textContent = busy ? "Экспорт..." : "Экспорт";
}

export function downloadReputation(data, format, withHeader = true) {
    if (format === "xlsx") {
        const worksheet = XLSX.utils.json_to_sheet(data);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Reputation");
        XLSX.writeFile(workbook, "reputation.xlsx");
        return;
    }

    const headers = Object.keys(data[0]).join("\t");
    const rows = data.map(
        row => Object.values(row).map(value => value ?? "").join("\t")
    );
    const output = withHeader ? [headers, ...rows] : rows;

    const blob = new Blob(
        [output.join("\n")],
        { type: "text/plain" }
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "reputation.txt";
    link.click();
    URL.revokeObjectURL(url);
}

export function openSaveListDialog() {
    document.getElementById("repListName").value = "";
    document.getElementById("repListDescription").value = "";
    repSaveListDialog.showModal();
}

export function closeSaveListDialog() {
    repSaveListDialog.close();
}

export function getSaveListForm() {
    return {
        name: document.getElementById("repListName").value.trim(),
        description:
            document.getElementById("repListDescription").value.trim(),
    };
}

export function setSaveListBusy(busy) {
    const button = document.getElementById("btnConfirmRepSaveList");
    button.disabled = busy;
    button.textContent = busy ? "Сохранение..." : "Сохранить";
}

export function setRecalcRunning(running) {
    recalcSpinner.classList.toggle("is-hidden", !running);
}

export function isRecalcRunning() {
    return !recalcSpinner.classList.contains("is-hidden");
}

export function openSettings(settings) {
    document.getElementById("settingMinScore").value =
        settings["feed_lists.min_score"];
    settingsDialog.showModal();
}

export function closeSettings() {
    settingsDialog.close();
}

export function getMinScore() {
    return document.getElementById("settingMinScore").value;
}

export function showCalcMode() {
    btnRepGeneral.classList.remove("is-hidden");
}

export function showGeneralMode() {
    repPreset.classList.remove("is-hidden");
    btnRepRecalc.classList.remove("is-hidden");
    btnRepSettings.classList.remove("is-hidden");
}
