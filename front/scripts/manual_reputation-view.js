import { escapeHtml, riskLabel } from './feed_lists_api.js';

const container = document.getElementById("calcs");
const paginationContainer = document.getElementById("pagination-container");

const itemsDialog = document.getElementById("calcItemsDialog");
const itemsTitle = document.getElementById("calcItemsTitle");
const itemsMeta = document.getElementById("calcItemsMeta");
const itemsTable = document.getElementById("calcItemsTable");
const itemsPagination = document.getElementById("calcItemsPagination");

const createCalcDialog = document.getElementById("createCalcDialog");
const calcProfile = document.getElementById("calcProfile");

function formatDate(value) {
    if (!value) return "-";
    return String(value).split(".")[0].replace("T", " ");
}

export function showLoading() {
    container.innerHTML = "<p style='padding:20px'>Загрузка...</p>";
    paginationContainer.innerHTML = "";
}

export function renderError(error) {
    container.innerHTML =
        `<p style='padding:20px; color:var(--color-danger)'>`
        + `Ошибка: ${escapeHtml(error.message)}</p>`;
}

function renderBadge(calc) {
    if (calc.status === "building") {
        return `<span class="badge badge--creating">Готовится</span>`;
    }

    if (calc.status === "ready") {
        return `<span class="badge badge--active">Готов</span>`;
    }

    return `
        <span
            class="badge badge--failed"
            title="${escapeHtml(calc.last_error)}"
        >Ошибка</span>
    `;
}

export function renderCalcs(calcs) {
    if (!calcs.length) {
        container.innerHTML = "<p style='padding:20px'>Расчётов пока нет</p>";
        return;
    }

    let html = `
        <table>
            <thead>
                <tr>
                    <th>ID</th>
                    <th>Источник</th>
                    <th>Профиль</th>
                    <th>Статус</th>
                    <th>Строк</th>
                    <th>Период</th>
                    <th>Создан</th>
                    <th>Создал</th>
                    <th>Действия</th>
                </tr>
            </thead>
            <tbody>
    `;

    calcs.forEach(calc => {
        const itemsAction = calc.status === "ready"
            ? `
                <button
                    class="btn btn--secondary btn--small"
                    onclick="window.openCalcItems(${calc.id})"
                >Предпросмотр</button>
                <button
                    class="btn btn--secondary btn--small"
                    onclick="window.location.href='/templates/reputation.html?calc=${calc.id}'"
                >Открыть</button>
            `
            : "";

        const deleteAction = calc.status !== "building"
            ? `
                <button
                    class="btn btn--danger btn--small"
                    onclick="window.deleteCalc(${calc.id})"
                >Удалить</button>
            `
            : "";

        html += `
            <tr>
                <td>${calc.id}</td>
                <td>${escapeHtml(calc.source)}</td>
                <td>
                    <div
                        class="calc-profile"
                        title="${escapeHtml(calc.profile)}"
                    >${escapeHtml(calc.profile) || "все"}</div>
                </td>
                <td>${renderBadge(calc)}</td>
                <td>${calc.status === "ready" ? calc.row_count : "-"}</td>
                <td>
                    с ${formatDate(calc.period_from)}<br>
                    по ${formatDate(calc.period_to)}
                </td>
                <td>${formatDate(calc.created_at)}</td>
                <td>${escapeHtml(calc.created_by)}</td>
                <td>
                    <div class="feed-actions">
                        ${itemsAction}${deleteAction}
                    </div>
                </td>
            </tr>
        `;
    });

    html += "</tbody></table>";
    container.innerHTML = html;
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
        () => onPage(page - 1)
    );

    pagination.querySelector("#btnNextPage")?.addEventListener(
        "click",
        () => onPage(page + 1)
    );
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

    return `
        <span class="risk ${className}">
            ${escapeHtml(riskLabel(level))}
        </span>
    `;
}

function renderGeo(row) {
    if (!row.country) {
        return `<span class="geo-cell geo-cell--unknown">неизвестно</span>`;
    }

    const city = row.city
        ? `<div class="geo-cell__city">${escapeHtml(row.city)}</div>`
        : "";

    return `
        <div class="geo-cell">
            <div class="geo-cell__country">
                ${escapeHtml(row.country)}
            </div>
            ${city}
        </div>
    `;
}

function renderAsn(row) {
    if (!row.asn_number && !row.asn_org) {
        return `<span class="geo-cell--unknown">-</span>`;
    }

    const org = escapeHtml(row.asn_org || "-");
    const num = row.asn_number ? `AS${row.asn_number}` : "";

    return `
        <div class="asn-cell">
            <div class="asn-cell__org" title="${org}">${org}</div>
            <div class="asn-cell__num">${num}</div>
        </div>
    `;
}

function renderDetails(row) {
    const items = [
        ["Всего событий", row.events_count],
        ["Макс. за 5 мин", row.max_5m_events],
        ["Макс. за час", row.max_hour_events],
        ["Активных 5-мин окон", row.active_5m_windows],
        ["Активных часов", row.active_hours],
        ["Активных дней", row.active_days],
        ["Впервые замечен", formatDate(row.first_seen)],
        ["Базовый score", row.base_score],
        ["Гео-надбавка", row.geo_bonus],
        ["Категория страны", row.geo_category || null],
    ];

    const cells = items.map(([label, value]) => `
        <div class="details-grid__item">
            <span class="details-grid__label">${label}</span>
            <span class="details-grid__value">${value ?? "-"}</span>
        </div>
    `).join("");

    return `<div class="details-grid">${cells}</div>`;
}

export function openItemsDialog(calcId, calc) {
    itemsTitle.textContent = `Расчёт #${calcId}`;
    itemsMeta.textContent = calc
        ? `Источник: ${calc.source} | профиль: ${calc.profile || "все"} | `
          + `период с ${formatDate(calc.period_from)} `
          + `по ${formatDate(calc.period_to)} | `
          + `рассчитан ${formatDate(calc.finished_at)} | `
          + `строк: ${calc.row_count}`
        : "";

    itemsTable.innerHTML = "Загрузка...";
    itemsPagination.innerHTML = "";
    itemsDialog.showModal();
}

export function renderItems(result, page, onPage) {
    const data = result.data || [];

    if (!data.length) {
        itemsTable.innerHTML = "<p>Подходящих данных нет</p>";
        itemsPagination.innerHTML = "";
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
                    <th>Последнее событие</th>
                </tr>
            </thead>
            <tbody>
    `;

    data.forEach((row, index) => {
        html += `
            <tr class="clickable" data-idx="${index}">
                <td>${escapeHtml(row.ip_address)}</td>
                <td>${renderScore(row)}</td>
                <td>${renderRisk(row.risk_level)}</td>
                <td>${renderGeo(row)}</td>
                <td>${renderAsn(row)}</td>
                <td>${formatDate(row.last_seen)}</td>
            </tr>
            <tr class="row-details is-hidden" data-details-for="${index}">
                <td colspan="6">${renderDetails(row)}</td>
            </tr>
        `;
    });

    html += "</tbody></table>";
    itemsTable.innerHTML = html;

    itemsTable.querySelectorAll("tr.clickable").forEach(row => {
        row.addEventListener("click", () => {
            const details = itemsTable.querySelector(
                `tr[data-details-for="${row.dataset.idx}"]`
            );

            row.classList.toggle("expanded");
            details.classList.toggle("is-hidden");
        });
    });

    itemsPagination.innerHTML = "";

    if ((result.total_pages || 1) <= 1) return;

    const pagination = document.createElement("div");
    pagination.className = "pagination";
    pagination.innerHTML = `
        <button id="btnItemsPrev" ${page <= 1 ? "disabled" : ""}>
            ← Назад
        </button>
        <span>Страница ${page} из ${result.total_pages}</span>
        <button
            id="btnItemsNext"
            ${page >= result.total_pages ? "disabled" : ""}
        >Вперёд →</button>
    `;

    itemsPagination.appendChild(pagination);

    pagination.querySelector("#btnItemsPrev")?.addEventListener(
        "click",
        () => onPage(page - 1)
    );

    pagination.querySelector("#btnItemsNext")?.addEventListener(
        "click",
        () => onPage(page + 1)
    );
}

export function renderItemsError(error) {
    itemsTable.innerHTML =
        `<p style='color:var(--color-danger)'>`
        + `Ошибка: ${escapeHtml(error.message)}</p>`;
}

export function openCreateDialog() {
    document.querySelector(
        'input[name="calcSource"][value="dosgate"]'
    ).checked = true;

    calcProfile.value = "";
    createCalcDialog.showModal();
}

export function closeCreateDialog() {
    createCalcDialog.close();
}

export function getCreateForm() {
    return {
        source: document.querySelector(
            'input[name="calcSource"]:checked'
        ).value,
        profile: calcProfile.value.trim(),
    };
}

export function setCreateBusy(busy) {
    const button = document.getElementById("btnConfirmCreateCalc");
    button.disabled = busy;
    button.textContent = busy ? "Создание..." : "Создать";
}
