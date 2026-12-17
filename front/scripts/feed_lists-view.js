import {
    escapeHtml,
    riskLabel,
    getCheckedExcludeIds,
} from './feed_lists_api.js';

const container = document.getElementById("feed-lists");
const paginationContainer = document.getElementById("pagination-container");
const ipSearchNote = document.getElementById("feed-ip-note");

const itemsDialog = document.getElementById("feedItemsDialog");
const itemsTitle = document.getElementById("feedItemsTitle");
const itemsMeta = document.getElementById("feedItemsMeta");
const itemsTable = document.getElementById("feedItemsTable");
const itemsPagination = document.getElementById("feedItemsPagination");

const btnEditItems = document.getElementById("btnEditItems");
const btnCancelItemsEdit = document.getElementById("btnCancelItemsEdit");
const btnDeleteItems = document.getElementById("btnDeleteItems");
const btnCloseItems = document.getElementById("btnCloseItems");

const appendDialog = document.getElementById("appendDialog");
const appendTitle = document.getElementById("appendTitle");
const appendRepPreset = document.getElementById("appendRepPreset");
const btnConfirmAppend = document.getElementById("btnConfirmAppend");

const createManualDialog = document.getElementById("createManualDialog");

const BUILD_KIND_LABELS = {
    create: "создание",
    append: "дополнение",
    delete: "удаление адресов",
    restore: "восстановление",
    auto: "автообновление",
};

const SOURCE_LABELS = {
    reputation: "Репутация",
    blocked_ips: "CH / blocked_ips",
    manual: "Вручную",
};

const APPEND_SOURCES = [
    "manual",
    "blocked_ips",
    "reputation",
    "reputation_calc",
];
const REPUTATION_APPEND_SOURCES = ["reputation", "reputation_calc"];

let appendAllowed = APPEND_SOURCES;
let appendCalcLocked = false;

function formatDate(value) {
    if (!value) return "-";
    return String(value).split(".")[0].replace("T", " ");
}

function truncate(value, max) {
    const text = String(value ?? "");
    return text.length > max ? text.slice(0, max) + "..." : text;
}

function renderSource(list) {
    if (list.source_type === "reputation" && list.calc_source) {
        return `Репутация: ${escapeHtml(list.calc_source)}, `
            + `${escapeHtml(list.calc_profile) || "все профили"}`;
    }

    return SOURCE_LABELS[list.source_type]
        || escapeHtml(list.source_type);
}

function renderBadge(list) {
    if (list.pending) {
        return `<span class="badge badge--creating">Обновляется</span>`;
    }

    if (!list.current_version) {
        return `
            <span
                class="badge badge--failed"
                title="${escapeHtml(list.last_error)}"
            >Ошибка</span>
        `;
    }

    if (list.status === "active") {
        return `
            <span
                class="badge badge--active"
                title="${escapeHtml(list.last_error)}"
            >Активен</span>
        `;
    }

    return `<span class="badge badge--inactive">Архив</span>`;
}

function renderActions(list) {
    const lock = list.busy ? "disabled" : "";

    if (!list.current_version) {
        return list.busy || list.is_system
            ? ""
            : `<button class="btn btn--danger btn--small"
                   onclick="window.deleteList(${list.id})"
               >Удалить</button>`;
    }

    const toggleAction = list.status === "active"
        ? `<button class="btn btn--secondary btn--small"
               onclick="window.setListStatus(${list.id}, 'archived')" ${lock}
           >Архив</button>`
        : `<button class="btn btn--secondary btn--small"
               onclick="window.setListStatus(${list.id}, 'active')" ${lock}
           >Вернуть</button>`;

    const exportActions = list.status === "active"
        ? `
            <button class="btn btn--secondary btn--small"
                onclick="window.exportList(${list.id}, 'txt')"
            >TXT</button>
            <button class="btn btn--secondary btn--small"
                onclick="window.exportList(${list.id}, 'json')"
            >JSON</button>
            <button class="btn btn--secondary btn--small"
                onclick="window.copyRemoteUrl(${list.id})"
                title="Скопировать адрес раздачи"
            >Адрес раздачи</button>
        `
        : "";

    const changeAction = list.status === "active"
        ? `<button class="btn btn--secondary btn--small"
               onclick="window.openAppendDialog(${list.id})" ${lock}
           >Изменить</button>`
        : "";

    if (list.is_system) {
        return `
            <button class="btn btn--secondary btn--small"
                onclick="window.openListItems(${list.id})"
            >Элементы</button>
            ${exportActions}
        `;
    }

    return `
        <button class="btn btn--secondary btn--small"
            onclick="window.openListItems(${list.id})"
        >Элементы</button>
        ${exportActions}
        ${changeAction}
        ${toggleAction}
        <button class="btn btn--danger btn--small"
            onclick="window.deleteList(${list.id})" ${lock}
        >Удалить</button>
    `;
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

export function renderLists(lists, expandedIds) {
    if (!lists.length) {
        container.innerHTML = "<p style='padding:20px'>Списков пока нет</p>";
        return;
    }

    let html = `
        <table>
            <thead>
                <tr>
                    <th></th><th>ID</th><th>Название</th><th>Описание</th>
                    <th>Источник</th><th>Статус</th><th>Элементов</th>
                    <th>Версия</th><th>Обновлён</th><th>Создал</th><th>Действия</th>
                </tr>
            </thead>
            <tbody>
    `;

    lists.forEach(list => {
        const toggle = list.has_history
            ? `<button class="btn btn--secondary btn--small"
                   onclick="window.toggleHistory(${list.id})"
               >${expandedIds.has(list.id) ? "▴" : "▾"}</button>`
            : "";

        html += `
            <tr>
                <td>${toggle}</td>
                <td>${list.id}</td>
                <td>
                    ${escapeHtml(list.name)}
                    ${list.is_system
                        ? '<div class="feed-mark">системный</div>'
                        : ""}
                </td>
                <td title="${escapeHtml(list.description)}">
                    ${escapeHtml(truncate(list.description, 60))}
                </td>
                <td>${renderSource(list)}</td>
                <td>${renderBadge(list)}</td>
                <td>${list.item_count}</td>
                <td>${list.current_version ? "v" + list.current_version : "-"}</td>
                <td>${formatDate(list.updated_at)}</td>
                <td>${escapeHtml(list.created_by)}</td>
                <td><div class="feed-actions">${renderActions(list)}</div></td>
            </tr>
        `;

        if (expandedIds.has(list.id)) {
            html += `
                <tr class="feed-history-row">
                    <td colspan="11" id="feed-history-${list.id}">
                        Загрузка...
                    </td>
                </tr>
            `;
        }
    });

    html += "</tbody></table>";
    container.innerHTML = html;
}

export function renderHistory(listId, list, cached) {
    const cell = document.getElementById(`feed-history-${listId}`);
    if (!cell) return;

    if (!cached) {
        cell.textContent = "Загрузка...";
        return;
    }

    if (!cached.data.length) {
        cell.textContent = "Прошлых версий нет";
        return;
    }

    const lock = list?.busy || list?.status !== "active"
        ? "disabled"
        : "";

    const rows = cached.data.map(version => `
        <tr>
            <td>v${version.version}</td>
            <td>${formatDate(version.created_at)}</td>
            <td>${version.item_count}</td>
            <td>${escapeHtml(version.created_by)}</td>
            <td>
                ${BUILD_KIND_LABELS[version.build_kind]
                    || escapeHtml(version.build_kind)}
            </td>
            <td>
                ${list?.is_system ? "" : `
                    <button class="btn btn--secondary btn--small"
                        onclick="window.restoreVersion(
                            ${listId},
                            ${version.version}
                        )"
                        ${lock}
                    >Восстановить</button>
                `}
            </td>
        </tr>
    `).join("");

    cell.innerHTML = `
        <div class="feed-history">
            <table>
                <thead>
                    <tr>
                        <th>Версия</th><th>Создана</th><th>Элементов</th>
                        <th>Создал</th><th>Тип</th><th></th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>
        </div>
    `;
}

export function renderHistoryError(listId, error) {
    const cell = document.getElementById(`feed-history-${listId}`);

    if (cell) {
        cell.innerHTML =
            `<span style="color:var(--color-danger)">`
            + `Ошибка: ${escapeHtml(error.message)}</span>`;
    }
}

export function renderPagination(page, totalPages, onPage) {
    paginationContainer.innerHTML = "";
    if (totalPages <= 1) return;

    const pagination = document.createElement("div");
    pagination.className = "pagination";
    pagination.innerHTML = `
        <button id="btnPrevPage" ${page <= 1 ? "disabled" : ""}>← Назад</button>
        <span>Страница ${page} из ${totalPages}</span>
        <button id="btnNextPage" ${page >= totalPages ? "disabled" : ""}>
            Вперёд →
        </button>
    `;

    paginationContainer.appendChild(pagination);
    pagination.querySelector("#btnPrevPage")
        ?.addEventListener("click", () => onPage(page - 1));
    pagination.querySelector("#btnNextPage")
        ?.addEventListener("click", () => onPage(page + 1));
}

export function clearPagination() {
    paginationContainer.innerHTML = "";
}

function renderItemScore(score) {
    if (score === null || score === undefined) return "-";

    const pct = Math.max(0, Math.min(100, score));

    return `
        <div class="score-cell">
            <span class="score-cell__value">${score.toFixed(1)}</span>
            <div class="score-cell__bar">
                <div class="score-cell__fill" style="width:${pct}%"></div>
            </div>
        </div>
    `;
}

function renderItemRisk(level) {
    if (!level) return "-";

    const known = ["suspicious", "bad", "high", "critical"];
    const className = known.includes(level)
        ? `risk--${level}`
        : "risk--suspicious";

    return `<span class="risk ${className}">
        ${escapeHtml(riskLabel(level))}
    </span>`;
}

export function renderIpResults(rows) {
    let html = `
        <table>
            <thead>
                <tr>
                    <th>Список</th><th>Совпадение</th><th>Score</th>
                    <th>Риск</th><th>ASN</th><th>Страна</th>
                    <th>Источник</th><th>Впервые</th><th>Последний раз</th>
                </tr>
            </thead>
            <tbody>
    `;

    rows.forEach(row => {
        const marks = [];
        if (row.list_status === "archived") marks.push("архив");
        if (row.busy) marks.push("обновляется");

        html += `
            <tr style="cursor:pointer"
                onclick="window.openListItems(${row.list_id})">
                <td>
                    ${escapeHtml(row.list_name)}
                    ${marks.length
                        ? `<div class="feed-mark">${marks.join(", ")}</div>`
                        : ""}
                </td>
                <td>
                    ${escapeHtml(row.value)}
                    ${row.value_type === "cidr"
                        ? '<div class="feed-mark">сеть</div>'
                        : ""}
                </td>
                <td>${renderItemScore(row.score)}</td>
                <td>${renderItemRisk(row.risk_level)}</td>
                <td>${row.asn ? "AS" + row.asn : "-"}</td>
                <td>${escapeHtml(row.country) || "-"}</td>
                <td>${escapeHtml(row.source) || "-"}</td>
                <td>${formatDate(row.first_seen)}</td>
                <td>${formatDate(row.last_seen)}</td>
            </tr>
        `;
    });

    html += "</tbody></table>";
    container.innerHTML = html;
}

export function setIpNote(html) {
    ipSearchNote.innerHTML = html;
}

export function clearIpSearch() {
    document.getElementById("feedIpSearch").value = "";
    ipSearchNote.innerHTML = "";
}

export function prepareItemsDialog(name) {
    itemsTitle.textContent = `Элементы списка "${name}"`;
    itemsMeta.textContent = "";
    itemsTable.innerHTML = "Загрузка...";
    itemsPagination.innerHTML = "";
}

export function showItemsDialog() {
    itemsDialog.showModal();
}

export function closeItemsDialog() {
    itemsDialog.close();
}

export function renderItemsControls({
    canEdit,
    editMode,
    deletePending,
    selectedCount,
}) {
    btnEditItems.classList.toggle("is-hidden", editMode || !canEdit);
    btnCancelItemsEdit.classList.toggle("is-hidden", !editMode);
    btnDeleteItems.classList.toggle("is-hidden", !editMode);

    btnEditItems.disabled = deletePending;
    btnCancelItemsEdit.disabled = deletePending;
    btnCloseItems.disabled = deletePending;
    btnDeleteItems.disabled = deletePending || selectedCount === 0;

    btnDeleteItems.textContent = deletePending
        ? "Создание версии..."
        : selectedCount
            ? `Удалить (${selectedCount})`
            : "Удалить";
}

export function setItemsInteractionPending({
    deletePending,
    currentPage,
    totalPages,
}) {
    itemsTable.querySelectorAll(".feed-item-select").forEach(checkbox => {
        checkbox.disabled = deletePending;
    });

    const previous = itemsPagination.querySelector("#btnItemsPrev");
    const next = itemsPagination.querySelector("#btnItemsNext");

    if (previous) previous.disabled = deletePending || currentPage <= 1;
    if (next) next.disabled = deletePending || currentPage >= totalPages;
}

export function renderItemsMeta(result) {
    itemsMeta.textContent =
        `Всего: ${result.total} | версия v${result.version} | `
        + `обновлён ${formatDate(result.updated_at)}`;
}

export function renderItemsTable(data, editMode, selectedValues) {
    if (!data.length) {
        itemsTable.innerHTML = "<p>Список пуст</p>";
        return;
    }

    let html = `
        <table>
            <thead>
                <tr>
                    ${editMode ? "<th></th>" : ""}
                    <th>Значение</th><th>Тип</th><th>Score</th><th>Риск</th>
                    <th>ASN</th><th>Страна</th><th>Источник</th>
                    <th>Впервые</th><th>Последний раз</th>
                </tr>
            </thead>
            <tbody>
    `;

    data.forEach(item => {
        const selection = editMode
            ? `
                <td>
                    <input
                        type="checkbox"
                        class="feed-item-select"
                        value="${escapeHtml(item.value)}"
                        aria-label="Выбрать ${escapeHtml(item.value)}"
                        ${selectedValues.has(item.value) ? "checked" : ""}
                    >
                </td>
            `
            : "";

        html += `
            <tr>
                ${selection}
                <td>${escapeHtml(item.value)}</td>
                <td>${escapeHtml(item.value_type)}</td>
                <td>${renderItemScore(item.score)}</td>
                <td>${renderItemRisk(item.risk_level)}</td>
                <td>${item.asn ? "AS" + item.asn : "-"}</td>
                <td>${escapeHtml(item.country) || "-"}</td>
                <td>${escapeHtml(item.source) || "-"}</td>
                <td>${formatDate(item.first_seen)}</td>
                <td>${formatDate(item.last_seen)}</td>
            </tr>
        `;
    });

    html += "</tbody></table>";
    itemsTable.innerHTML = html;
}

export function renderItemsPagination(page, totalPages, onPage) {
    itemsPagination.innerHTML = "";
    if (totalPages <= 1) return;

    const pagination = document.createElement("div");
    pagination.className = "pagination";
    pagination.innerHTML = `
        <button id="btnItemsPrev" ${page <= 1 ? "disabled" : ""}>
            ← Назад
        </button>
        <span>Страница ${page} из ${totalPages}</span>
        <button id="btnItemsNext" ${page >= totalPages ? "disabled" : ""}>
            Вперёд →
        </button>
    `;

    itemsPagination.appendChild(pagination);
    pagination.querySelector("#btnItemsPrev")
        ?.addEventListener("click", () => onPage(page - 1));
    pagination.querySelector("#btnItemsNext")
        ?.addEventListener("click", () => onPage(page + 1));
}

export function renderItemsError(error) {
    itemsTable.innerHTML =
        `<p style="color:var(--color-danger)">`
        + `Ошибка: ${escapeHtml(error.message)}</p>`;
}

export function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
}

export function copyText(value) {
    const field = document.createElement("textarea");
    field.value = value;
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    return copied;
}

function appendFilterValue(id) {
    return document.getElementById(id).value.trim();
}

function appendPeriodTime(id, fallback) {
    const value = appendFilterValue(id) || fallback;
    return value.length === 5 ? `${value}:00` : value;
}

function fillAppendCalc(source, profile) {
    const known = source === "ipban" ? "ipban" : "dosgate";
    document.querySelector(
        `input[name="appendCalcSource"][value="${known}"]`
    ).checked = true;
    document.getElementById("appendCalcProfile").value = profile || "";
}

export function showAppendSource(source) {
    const fromReputation = REPUTATION_APPEND_SOURCES.includes(source);

    document.getElementById("appendBlock_manual")
        .classList.toggle("is-hidden", source !== "manual");
    document.getElementById("appendBlock_blocked_ips")
        .classList.toggle("is-hidden", source !== "blocked_ips");
    document.getElementById("appendBlock_reputation_calc")
        .classList.toggle("is-hidden", source !== "reputation_calc");
    document.getElementById("appendBlock_reputation")
        .classList.toggle("is-hidden", !fromReputation);
    document.getElementById("appendRepPresetField")
        .classList.toggle("is-hidden", source !== "reputation");
    document.getElementById("appendExcludeBlock")
        .classList.toggle("is-hidden", source === "manual");
}

export function setupAppendSources(list) {
    appendAllowed = list?.source_type === "reputation"
        ? REPUTATION_APPEND_SOURCES
        : APPEND_SOURCES;

    document.querySelectorAll('input[name="appendSource"]').forEach(radio => {
        radio.closest("label").classList.toggle(
            "is-hidden",
            !appendAllowed.includes(radio.value)
        );
    });

    appendCalcLocked = !!list?.calc_source;

    document.querySelectorAll(
        'input[name="appendCalcSource"]'
    ).forEach(radio => {
        radio.disabled = appendCalcLocked;
    });

    document.getElementById("appendCalcProfile").disabled =
        appendCalcLocked;

    document.getElementById("appendCalcNote").textContent =
        appendCalcLocked
            ? "Репутация будет рассчитана заново по источнику и профилю, "
              + "из которых создан список."
            : "Репутация будет рассчитана заново по выбранным источнику "
              + "и профилю за последние 7 дней.";

    fillAppendCalc(list?.calc_source, list?.calc_profile);
    return appendAllowed;
}

export function fillAppendForm(source, filters, calc) {
    const known = appendAllowed.includes(source)
        ? source
        : appendAllowed[0];

    showAppendSource(known);
    document.querySelector(
        `input[name="appendSource"][value="${known}"]`
    ).checked = true;

    const filter = filters || {};
    const periodFrom =
        filter.period?.from ?? filter.period?.from_date ?? "";
    const periodTo =
        filter.period?.to ?? filter.period?.to_date ?? "";

    document.getElementById("appendManualValues").value = "";

    document.getElementById("appendChDate").value =
        (filter.blocked_at || "").split(" ")[0];

    document.getElementById("appendChDateFrom").value =
        periodFrom.split(" ")[0];
    document.getElementById("appendChTimeFrom").value =
        periodFrom.split(" ")[1] || "00:00:00";

    document.getElementById("appendChDateTo").value =
        periodTo.split(" ")[0];
    document.getElementById("appendChTimeTo").value =
        periodTo.split(" ")[1] || "23:59:59";

    document.getElementById("appendChIp").value = filter.ip || "";
    document.getElementById("appendChSource").value = filter.source || "";
    document.getElementById("appendChProfile").value = filter.profile || "";

    document.getElementById("appendRepScoreFrom").value =
        filter.score_from ?? "";
    document.getElementById("appendRepScoreTo").value =
        filter.score_to ?? "";
    document.getElementById("appendRepIp").value = filter.ip || "";
    document.getElementById("appendRepAsn").value =
        (filter.asn || []).join(", ");
    document.getElementById("appendRepAsnExclude").checked =
        !!filter.asn_exclude;
    document.getElementById("appendRepCountries").value =
        (filter.country || []).join(", ");
    document.getElementById("appendRepCountryExclude").checked =
        !!filter.country_exclude;

    if (!appendCalcLocked && calc?.source) {
        fillAppendCalc(calc.source, calc.profile);
    }
}

export function selectPreset(key) {
    const known = [...appendRepPreset.options]
        .some(option => option.value === key);
    appendRepPreset.value = known ? key : "";
}

export function collectAppendPayload() {
    const source = document.querySelector(
        'input[name="appendSource"]:checked'
    ).value;

    const payload = {
        source,
        values: null,
        blocked_ips_filters: null,
        reputation_filters: null,
    };

    if (source === "manual") {
        const values = document.getElementById("appendManualValues").value
            .split("\n")
            .map(value => value.trim())
            .filter(Boolean);

        if (!values.length) {
            throw new Error("Добавьте хотя бы одно значение");
        }

        payload.values = values;
        return payload;
    }

    const excludeIds = getCheckedExcludeIds(
        document.getElementById("appendExcludeLists")
    );

    if (source === "blocked_ips") {
        const filters = {};
        const exact = appendFilterValue("appendChDate");
        if (exact) filters.blocked_at = exact;

        const from = appendFilterValue("appendChDateFrom");
        const to = appendFilterValue("appendChDateTo");

        if (from || to) {
            filters.period = {};

            if (from) {
                filters.period.from =
                    `${from} ${appendPeriodTime("appendChTimeFrom", "00:00:00")}`;
            }

            if (to) {
                filters.period.to =
                    `${to} ${appendPeriodTime("appendChTimeTo", "23:59:59")}`;
            }
        }

        if (appendFilterValue("appendChIp")) {
            filters.ip = appendFilterValue("appendChIp");
        }
        if (appendFilterValue("appendChSource")) {
            filters.source = appendFilterValue("appendChSource");
        }
        if (appendFilterValue("appendChProfile")) {
            filters.profile = appendFilterValue("appendChProfile");
        }
        if (excludeIds.length) filters.exclude_list_ids = excludeIds;

        payload.blocked_ips_filters = filters;
        return payload;
    }

    const parseList = value => value
        .split(",")
        .map(item => item.trim())
        .filter(Boolean);

    const filters = {};
    const scoreFrom = appendFilterValue("appendRepScoreFrom");
    const scoreTo = appendFilterValue("appendRepScoreTo");

    if (scoreFrom) filters.score_from = Number(scoreFrom);
    if (scoreTo) filters.score_to = Number(scoreTo);
    if (appendFilterValue("appendRepIp")) {
        filters.ip = appendFilterValue("appendRepIp");
    }

    const asn = parseList(appendFilterValue("appendRepAsn"))
        .map(Number)
        .filter(Number.isFinite);

    if (asn.length) {
        filters.asn = asn;
        filters.asn_exclude =
            document.getElementById("appendRepAsnExclude").checked;
    }

    const country = parseList(
        appendFilterValue("appendRepCountries")
    ).map(item => item.toUpperCase());

    if (country.length) {
        filters.country = country;
        filters.country_exclude =
            document.getElementById("appendRepCountryExclude").checked;
    }

    if (excludeIds.length) filters.exclude_list_ids = excludeIds;
    if (source === "reputation" && appendRepPreset.value) {
        filters.preset = appendRepPreset.value;
    }

    payload.reputation_filters = filters;

    if (source === "reputation_calc") {
        payload.calc_source = document.querySelector(
            'input[name="appendCalcSource"]:checked'
        ).value;
        payload.calc_profile =
            appendFilterValue("appendCalcProfile") || null;
    }

    return payload;
}

export function setAppendTitle(listId, name) {
    appendTitle.textContent =
        `Изменение списка "${name ?? "#" + listId}"`;
}

export function showAppendDialog() {
    appendDialog.showModal();
}

export function closeAppendDialog() {
    appendDialog.close();
}

export function setAppendBusy(busy, text = "Добавление...") {
    btnConfirmAppend.disabled = busy;
    btnConfirmAppend.textContent = busy ? text : "Добавить";
}

export function resetAppendExcludeNote() {
    const note = document.getElementById("appendExcludeNote");
    note.classList.add("is-hidden");
}

export function showAppendExcludeNote(removedCount) {
    if (removedCount <= 0) return;

    const note = document.getElementById("appendExcludeNote");
    note.textContent =
        `Исключений убрано: ${removedCount}, `
        + "эти списки удалены или не активны";
    note.classList.remove("is-hidden");
}

export function openCreateManualDialog() {
    document.getElementById("manualListName").value = "";
    document.getElementById("manualListDescription").value = "";
    document.getElementById("manualListValues").value = "";
    createManualDialog.showModal();
}

export function closeCreateManualDialog() {
    createManualDialog.close();
}

export function getCreateManualForm() {
    return {
        name: document.getElementById("manualListName").value.trim(),
        description:
            document.getElementById("manualListDescription").value.trim(),
        values: document.getElementById("manualListValues").value
            .split("\n")
            .map(value => value.trim())
            .filter(Boolean),
    };
}

export function setCreateManualBusy(busy) {
    const button = document.getElementById("btnConfirmCreateManual");
    button.disabled = busy;
    button.textContent = busy ? "Создание..." : "Создать";
}
