import { escapeHtml } from './feed_lists_api.js';

const loginPage = document.querySelector(".login-page");
const appRoot = document.querySelector(".app");
const container = document.getElementById("data-list");
const paginationContainer = document.getElementById("pagination-container");
const selectionMeta = document.getElementById("eventsSelection");
const btnSaveList = document.getElementById("btnSaveList");

export function showApp() {
    loginPage.classList.add("is-hidden");
    appRoot.classList.remove("is-hidden");
}

export function showLogin() {
    appRoot.classList.add("is-hidden");
    loginPage.classList.remove("is-hidden");
}

export function showMessage(text) {
    alert(text);
}

export function openDialog(id) {
    document.getElementById(id).showModal();
}

export function closeDialog(id) {
    document.getElementById(id).close();
}

export function readLoginForm() {
    const form = document.querySelector(".login-form");
    return { login: form.elements["login"].value.trim(), password: form.elements["password"].value };
}

export function resetLoginForm() {
    document.querySelector(".login-form").reset();
}

export function readDGForm() {
    return {
        name: document.getElementById("dgName").value.trim(),
        filter_expired: document.getElementById("dgFilterExpired").checked,
        data: {
            id: document.getElementById("dgId").value.trim(),
        }
    };
}

export function resetUploadForm() {
    document.getElementById("uploadSource").value = "";
    document.getElementById("uploadProfile").value = "";
}

export function readUploadForm() {
    return {
        file: document.getElementById("fileInput").files[0],
        source: document.getElementById("uploadSource").value.trim(),
        profile: document.getElementById("uploadProfile").value.trim(),
    };
}

export function setUploadFormat(format) {
    const input = document.getElementById("fileInput");
    input.value = "";
    input.accept = format === "xlsx" ? ".xlsx" : ".txt";
}

export function clearUploadFile() {
    document.getElementById("fileInput").value = "";
}

export function readExportOptions() {
    return {
        format: document.querySelector('input[name="exportFormat"]:checked').value,
        uniqueIPs: document.getElementById("exportUniqueIPs").checked,
        onlyIPField: document.getElementById("exportOnlyIPField").checked,
    };
}

export function resetListForm() {
    document.getElementById("chListName").value = "";
    document.getElementById("chListDescription").value = "";
}

export function readListForm() {
    return {
        name: document.getElementById("chListName").value.trim(),
        description: document.getElementById("chListDescription").value.trim(),
    };
}

export function readFilterForm(prefix) {
    return {
        date: document.getElementById(`${prefix}Date`).value,
        dateFrom: document.getElementById(`${prefix}DateFrom`).value,
        timeFrom: document.getElementById(`${prefix}TimeFrom`).value,
        dateTo: document.getElementById(`${prefix}DateTo`).value,
        timeTo: document.getElementById(`${prefix}TimeTo`).value,
        ip: document.getElementById(`${prefix}IP`).value,
        source: document.getElementById(`${prefix}Source`).value,
        profile: document.getElementById(`${prefix}Profile`).value,
    };
}

export function fillFilterForm(prefix, filters) {
    document.getElementById(`${prefix}Date`).value = filters.blocked_at || "";
    document.getElementById(`${prefix}DateFrom`).value = filters.period?.from?.split(" ")[0] || "";
    document.getElementById(`${prefix}TimeFrom`).value = filters.period?.from?.split(" ")[1] || "";
    document.getElementById(`${prefix}DateTo`).value = filters.period?.to?.split(" ")[0] || "";
    document.getElementById(`${prefix}TimeTo`).value = filters.period?.to?.split(" ")[1] || "";
    document.getElementById(`${prefix}IP`).value = filters.ip || "";
    document.getElementById(`${prefix}Source`).value = filters.source || "";
    document.getElementById(`${prefix}Profile`).value = filters.profile || "";
}

function selectionText(filters, total) {
    const parts = [];
    if (filters.blocked_at) parts.push(`за ${filters.blocked_at}`);
    if (filters.period?.from) parts.push(`с ${filters.period.from}`);
    if (filters.period?.to) parts.push(`по ${filters.period.to}`);
    if (filters.source) parts.push(`источник ${filters.source}`);
    if (total != null) parts.push(`найдено ${total.toLocaleString("ru-RU")}`);
    return parts.join(", ");
}

export function renderLoading(filters) {
    selectionMeta.textContent = selectionText(filters, null);
    container.innerHTML = '<p class="events-message">Загрузка...</p>';
    paginationContainer.innerHTML = "";
}

export function renderError(message) {
    container.innerHTML = `<p class="events-message events-message--error">Ошибка: ${escapeHtml(message)}</p>`;
    btnSaveList.classList.add("is-hidden");
}

export function renderEvents({ rows, page, totalPages, total, filters, onPage }) {
    selectionMeta.textContent = selectionText(filters, total);
    btnSaveList.classList.toggle("is-hidden", rows.length === 0);
    paginationContainer.innerHTML = "";

    if (!rows.length) {
        container.innerHTML = '<p class="events-message">Данные не найдены по заданным фильтрам</p>';
        return;
    }

    const headers = Object.keys(rows[0]);
    const body = rows.map(row =>
        `<tr>${headers.map(key => `<td>${escapeHtml(row[key])}</td>`).join('')}</tr>`).join('');
    container.innerHTML = `<table><thead><tr>${headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`
        + `<tbody>${body}</tbody></table>`;

    if (totalPages > 1) renderPagination(page, totalPages, onPage);
}

function renderPagination(page, totalPages, onPage) {
    const pag = document.createElement("div");
    pag.className = "pagination";
    pag.innerHTML = `
        <button id="btnPrevPage" ${page <= 1 ? 'disabled' : ''}>← Назад</button>
        <span>Страница ${page} из ${totalPages}</span>
        <button id="btnNextPage" ${page >= totalPages ? 'disabled' : ''}>Вперёд →</button>
    `;
    paginationContainer.appendChild(pag);

    pag.querySelector("#btnPrevPage").addEventListener("click", () => { if (page > 1) onPage(page - 1); });
    pag.querySelector("#btnNextPage").addEventListener("click", () => { if (page < totalPages) onPage(page + 1); });
}

export function scrollToTop() {
    const dataScreen = document.querySelector(".data-screen");
    if (dataScreen) dataScreen.scrollTop = 0;
}

export function setExportPeriodWarning(tooLong) {
    document.getElementById("exportPeriodWarning").classList.toggle("is-hidden", !tooLong);
    document.getElementById("btnConfirmExport").disabled = tooLong;
}

export function setButton(id, disabled, text) {
    const button = document.getElementById(id);
    button.disabled = disabled;
    button.textContent = text;
}

export function downloadRows(rows, format) {
    if (format === "xlsx") {
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "BlockedIPs");
        XLSX.writeFile(wb, "export.xlsx");
        return;
    }
    const headers = Object.keys(rows[0]).join("\t");
    const lines = rows.map(row => Object.values(row).map(v => v ?? "").join("\t"));
    const blob = new Blob([[headers, ...lines].join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "export.txt";
    a.click();
    URL.revokeObjectURL(url);
}
