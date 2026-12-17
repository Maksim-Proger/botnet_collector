import * as Auth from './auth.js';
import { initProfilePanel, requireAuthOrRedirect } from './app_shell.js';
import {
    confirmExcludes,
    hasForbiddenNameChars,
    NAME_CHARS_ERROR,
    renderExcludeOptions,
    renderPresetOptions,
} from './feed_lists_api.js';
import * as Data from './reputation-data.js';
import * as View from './reputation-view.js';

const LOGIN_PAGE = '/templates/auth.html';
const PAGE_SIZE = 100;

const pageParams = new URLSearchParams(window.location.search);
const calcId = pageParams.get("calc");

const RISK_SCORES = {
    highplus: { score_from: 60 },
    critical: { score_from: 80 },
    high: { score_from: 60, score_to: 79.9 },
    bad: { score_from: 40, score_to: 59.9 },
    suspicious: { score_from: 20, score_to: 39.9 },
};

const repExcludeLists = document.getElementById("repExcludeLists");
const repPreset = document.getElementById("repPreset");

let currentFilters = {};
let currentPage = 1;
let currentTotalPages = 1;
let currentSearchId = null;
let currentPreset = "";
let currentLoad = 0;
let recalcTimer = null;

Auth.setSessionExpiredHandler(() => window.location.replace(LOGIN_PAGE));
requireAuthOrRedirect();

initProfilePanel({
    onLogout: async () => {
        await Auth.logout();
        window.location.replace(LOGIN_PAGE);
    },
});

async function loadCalcMeta() {
    try {
        const calc = await Data.fetchCalcMeta(calcId);
        View.renderCalcMeta(calc);
    } catch (error) {
        if (error.message === "Unauthorized") return;
        View.renderCalcMetaError(error);
    }
}

function goToPage(page) {
    View.scrollToTop();
    load(page);
}

async function load(page = 1) {
    const loadId = ++currentLoad;
    View.showLoading();

    try {
        const result = await Data.fetchReputationPage({
            calcId,
            preset: currentPreset,
            filters: currentFilters,
            searchId: currentSearchId,
            page,
            pageSize: PAGE_SIZE,
        });

        if (loadId !== currentLoad) return;

        const data = result.data || [];
        currentPage = result.page || page;
        currentSearchId = result.search_id || null;

        if (!calcId) View.renderSnapshotMeta(data);

        if (result.total_pages != null) {
            currentTotalPages = result.total_pages;
        }

        View.renderTable(data, calcId);
        View.renderPagination(
            currentPage,
            currentTotalPages,
            goToPage
        );

        if (result.total != null) {
            View.setActionsVisible(result.total > 0);
        }
    } catch (error) {
        if (
            error.message === "Unauthorized"
            || loadId !== currentLoad
        ) return;

        View.renderLoadError(error, calcId);
    }
}

async function exportReputation() {
    const { onlyIp, format } = View.getExportOptions();
    View.setExportBusy(true);

    try {
        const result = await Data.exportReputation({
            calcId,
            preset: currentPreset,
            filters: currentFilters,
            searchId: currentSearchId,
            onlyIp,
        });

        currentSearchId = result.searchId;

        if (!result.data.length) {
            alert("Нет данных для экспорта.");
            return;
        }

        View.downloadReputation(result.data, format, !onlyIp);
        View.closeExportDialog();
    } catch (error) {
        if (error.message !== "Unauthorized") {
            alert(`Ошибка экспорта: ${error.message}`);
        }
    } finally {
        View.setExportBusy(false);
    }
}

document.getElementById("btnRepFilter").addEventListener("click", () => {
    View.openFilterDialog();
    renderExcludeOptions(
        repExcludeLists,
        currentFilters.exclude_list_ids || []
    ).catch(() => {});
});

document.getElementById("btnRepExport").addEventListener(
    "click",
    View.openExportDialog
);

document.getElementById("btnRepSaveList").addEventListener(
    "click",
    View.openSaveListDialog
);

document.getElementById("btnConfirmRepSaveList").addEventListener(
    "click",
    async () => {
        const { name, description } = View.getSaveListForm();

        if (!name) return alert("Введите название списка");
        if (hasForbiddenNameChars(name)) return alert(NAME_CHARS_ERROR);

        View.setSaveListBusy(true);

        try {
            const filters = currentSearchId
                ? { ...currentFilters, search_id: currentSearchId }
                : { ...currentFilters };

            const created = await Data.saveReputationList({
                name,
                description,
                filters,
                calcId,
                preset: currentPreset,
            });

            alert(
                `Список "${created.name}" создаётся в фоне, `
                + "статус можно смотреть в каталоге фид-листов"
            );
            View.closeSaveListDialog();
        } catch (error) {
            if (error.message !== "Unauthorized") {
                alert(`Ошибка: ${error.message}`);
            }
        } finally {
            View.setSaveListBusy(false);
        }
    }
);

document.getElementById("btnApplyRepFilters").addEventListener(
    "click",
    () => {
        if (!confirmExcludes(repExcludeLists)) return;

        currentFilters = View.collectFilters();
        currentSearchId = null;
        View.updateFilterActive(currentFilters);
        View.closeFilterDialog();
        load(1);
    }
);

document.getElementById("btnResetRepFilters").addEventListener(
    "click",
    () => {
        View.resetFilterFields();
        currentFilters = {};
        currentSearchId = null;
        View.updateFilterActive(currentFilters);
        View.closeFilterDialog();
        load(1);
    }
);

document.getElementById("btnConfirmRepExport").addEventListener(
    "click",
    exportReputation
);

document.getElementById("btnRepGeneral").addEventListener("click", () => {
    window.location.href = "/templates/reputation.html";
});

repPreset.addEventListener("change", () => {
    currentPreset = repPreset.value;
    currentSearchId = null;
    load(1);
});

async function checkRecalcStatus() {
    clearTimeout(recalcTimer);

    let running = null;

    try {
        running = await Data.fetchRecalcStatus();
    } catch (error) {
        if (error.message === "Unauthorized") return;
    }

    const wasRunning = View.isRecalcRunning();

    if (running === null) {
        if (wasRunning) {
            recalcTimer = setTimeout(checkRecalcStatus, 5000);
        }
        return;
    }

    View.setRecalcRunning(running);

    if (running) {
        recalcTimer = setTimeout(checkRecalcStatus, 5000);
    } else if (wasRunning) {
        currentSearchId = null;
        load(1);
    }
}

document.getElementById("btnRepRecalc").addEventListener(
    "click",
    async () => {
        try {
            const result = await Data.startRecalculation();
            View.setRecalcRunning(true);
            alert(
                result.status === "started"
                    ? "Расчёт запущен"
                    : "Расчёт уже обновляется"
            );
            checkRecalcStatus();
        } catch (error) {
            if (error.message !== "Unauthorized") {
                alert(`Ошибка: ${error.message}`);
            }
        }
    }
);

document.getElementById("btnRepSettings").addEventListener(
    "click",
    async () => {
        try {
            const settings = await Data.fetchSettings();
            View.openSettings(settings);
        } catch (error) {
            if (error.message !== "Unauthorized") {
                alert(`Ошибка: ${error.message}`);
            }
        }
    }
);

document.getElementById("btnSaveSettings").addEventListener(
    "click",
    async () => {
        try {
            await Data.saveMinScore(View.getMinScore());
            View.closeSettings();
            alert("Настройки сохранены");
        } catch (error) {
            if (error.message !== "Unauthorized") {
                alert(`Ошибка: ${error.message}`);
            }
        }
    }
);

if (calcId) {
    View.showCalcMode();
    loadCalcMeta();
} else {
    View.showGeneralMode();
    await renderPresetOptions(repPreset);

    const requestedPreset = pageParams.get("preset");
    const preset = requestedPreset === "general" ? "" : requestedPreset;

    if ([...repPreset.options].some(option => option.value === preset)) {
        repPreset.value = preset;
        currentPreset = preset;
    }

    const filters = {};
    const risk = RISK_SCORES[pageParams.get("risk")];

    if (risk) Object.assign(filters, risk);

    const country = (pageParams.get("country") || "")
        .split(",")
        .map(value => value.trim().toUpperCase())
        .filter(Boolean);

    if (country.length) filters.country = country;

    const asn = (pageParams.get("asn") || "")
        .split(",")
        .map(value => Number(value.trim()))
        .filter(value => Number.isSafeInteger(value) && value > 0);

    if (asn.length) filters.asn = asn;

    View.setFilterFields(filters);
    currentFilters = View.collectFilters();
    View.updateFilterActive(currentFilters);

    if (window.location.search) {
        history.replaceState(null, "", window.location.pathname);
    }

    checkRecalcStatus();
}

load();
