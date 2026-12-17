import * as Auth from './auth.js';
import { requireAuthOrRedirect, initProfilePanel } from './app_shell.js';
import {
    confirmExcludes,
    escapeHtml,
    hasForbiddenNameChars,
    NAME_CHARS_ERROR,
    IP_REGEX,
    renderExcludeOptions,
    renderPresetOptions,
} from './feed_lists_api.js';
import * as Data from './feed_lists_api.js';
import * as View from './feed_lists-view.js';

const LOGIN_PAGE = '/templates/auth.html';
const PAGE_SIZE = 50;
const ITEMS_PAGE_SIZE = 100;

const searchInput = document.getElementById("feedSearch");
const showArchived = document.getElementById("feedShowArchived");
const ipSearchInput = document.getElementById("feedIpSearch");

const itemsDialog = document.getElementById("feedItemsDialog");
const itemsTable = document.getElementById("feedItemsTable");

const appendRepPreset = document.getElementById("appendRepPreset");
const appendExcludeLists = document.getElementById("appendExcludeLists");

let currentPage = 1;
let currentItemsListId = null;
let currentItemsVersion = null;
let currentItemsPage = 1;
let currentItemsTotal = 0;
let currentItemsData = [];
let currentItemsLoad = 0;
let itemsEditMode = false;
let itemsDeletePending = false;
let currentItemsTotalPages = 1;

const selectedItemValues = new Set();

let appendListId = null;
let appendLoad = 0;
let searchDebounce = null;
let refreshTimer = null;
let ipSearchDebounce = null;
let ipResultsShown = false;

const listsById = new Map();
const foundListNames = new Map();
const versionsByList = new Map();
const expandedIds = new Set();

Auth.setSessionExpiredHandler(() => window.location.replace(LOGIN_PAGE));
requireAuthOrRedirect();

initProfilePanel({
    onLogout: async () => {
        await Auth.logout();
        window.location.replace(LOGIN_PAGE);
    },
});

function storeLists(lists) {
    listsById.clear();
    lists.forEach(list => listsById.set(list.id, list));

    expandedIds.forEach(id => {
        if (!listsById.get(id)?.has_history) expandedIds.delete(id);
    });

    [...versionsByList.keys()].forEach(id => {
        if (!listsById.has(id)) versionsByList.delete(id);
    });
}

function renderCurrentLists() {
    View.renderLists([...listsById.values()], expandedIds);
}

async function loadLists(page = 1) {
    if (ipResultsShown) return;

    currentPage = page;
    View.showLoading();

    try {
        const result = await Data.fetchFeedLists({
            search: searchInput.value.trim(),
            status: "",
            page,
            pageSize: PAGE_SIZE,
        });

        if (ipResultsShown) return;

        let lists = result.data || [];

        if (!showArchived.checked) {
            lists = lists.filter(list => list.status !== "archived");
        }

        storeLists(lists);
        renderCurrentLists();
        View.renderPagination(
            result.page || 1,
            result.total_pages || 1,
            loadLists
        );
        refreshExpanded();

        clearTimeout(refreshTimer);

        if (lists.some(list => list.pending)) {
            refreshTimer = setTimeout(() => loadLists(currentPage), 4000);
        }
    } catch (error) {
        if (error.message === "Unauthorized") return;
        View.renderError(error);
    }
}

async function loadVersions(listId) {
    try {
        const result = await Data.fetchFeedListVersions(listId);

        versionsByList.set(listId, {
            forVersion: result.current_version,
            data: result.data || [],
        });

        View.renderHistory(
            listId,
            listsById.get(listId),
            versionsByList.get(listId)
        );
    } catch (error) {
        if (error.message === "Unauthorized") return;
        View.renderHistoryError(listId, error);
    }
}

function refreshExpanded() {
    expandedIds.forEach(listId => {
        const list = listsById.get(listId);
        const cached = versionsByList.get(listId);

        if (cached && list && cached.forVersion === list.current_version) {
            View.renderHistory(listId, list, cached);
        } else {
            versionsByList.delete(listId);
            View.renderHistory(listId, list, null);
            loadVersions(listId);
        }
    });
}

window.toggleHistory = listId => {
    if (expandedIds.has(listId)) {
        expandedIds.delete(listId);
    } else {
        expandedIds.add(listId);
    }

    renderCurrentLists();
    refreshExpanded();
};

function showCatalog(note) {
    View.setIpNote(note);

    if (!ipResultsShown) return;

    ipResultsShown = false;
    loadLists(currentPage);
}

function resetIpSearch() {
    clearTimeout(ipSearchDebounce);
    View.clearIpSearch();
    ipResultsShown = false;
}

async function searchIp(ip) {
    try {
        const result = await Data.searchIpInLists(ip);

        if (ipSearchInput.value.trim() !== ip) return;

        if (!result.total) {
            showCatalog(
                "<p style='padding:20px 20px 0'>"
                + "IP не найден ни в одном списке</p>"
            );
            return;
        }

        const rows = result.data || [];
        foundListNames.clear();
        rows.forEach(row => foundListNames.set(row.list_id, row.list_name));

        clearTimeout(refreshTimer);
        ipResultsShown = true;
        View.setIpNote("");
        View.clearPagination();
        View.renderIpResults(rows);
    } catch (error) {
        if (
            error.message === "Unauthorized"
            || ipSearchInput.value.trim() !== ip
        ) return;

        showCatalog(
            `<p style='padding:20px 20px 0; color:var(--color-danger)'>`
            + `Ошибка: ${escapeHtml(error.message)}</p>`
        );
    }
}

function canEditCurrentItems() {
    const list = listsById.get(currentItemsListId);

    return Boolean(
        list
        && list.status === "active"
        && list.current_version
        && !list.busy
        && !list.is_system
        && currentItemsTotal > 0
    );
}

function renderItemsEditControls() {
    View.renderItemsControls({
        canEdit: canEditCurrentItems(),
        editMode: itemsEditMode,
        deletePending: itemsDeletePending,
        selectedCount: selectedItemValues.size,
    });
}

function applyItemsDeletePending() {
    renderItemsEditControls();
    View.setItemsInteractionPending({
        deletePending: itemsDeletePending,
        currentPage: currentItemsPage,
        totalPages: currentItemsTotalPages,
    });
}

function setItemsEditMode(enabled) {
    if (itemsDeletePending) return;

    itemsEditMode = enabled;
    selectedItemValues.clear();

    renderItemsEditControls();
    View.renderItemsTable(
        currentItemsData,
        itemsEditMode,
        selectedItemValues
    );
}

window.openListItems = async listId => {
    currentItemsListId = listId;
    currentItemsVersion = null;
    currentItemsPage = 1;
    currentItemsTotal = 0;
    currentItemsData = [];
    currentItemsTotalPages = 1;
    itemsEditMode = false;
    itemsDeletePending = false;
    selectedItemValues.clear();

    const name =
        foundListNames.get(listId)
        ?? listsById.get(listId)?.name
        ?? `#${listId}`;

    View.prepareItemsDialog(name);
    renderItemsEditControls();
    View.showItemsDialog();

    await loadItems(1);
};

async function loadItems(page) {
    if (itemsDeletePending) return;

    const loadId = ++currentItemsLoad;

    try {
        const result = await Data.fetchFeedListItems(
            currentItemsListId,
            page,
            ITEMS_PAGE_SIZE
        );

        if (loadId !== currentItemsLoad) return;

        if (
            itemsEditMode
            && currentItemsVersion !== null
            && currentItemsVersion !== result.version
        ) {
            itemsEditMode = false;
            selectedItemValues.clear();

            alert(
                "Версия списка изменилась. "
                + "Режим редактирования отключён, выбор адресов сброшен."
            );
        }

        currentItemsVersion = result.version;
        currentItemsPage = result.page || page;
        currentItemsTotalPages = result.total_pages || 1;
        currentItemsTotal = result.total || 0;
        currentItemsData = result.data || [];

        View.renderItemsMeta(result);
        renderItemsEditControls();
        View.renderItemsTable(
            currentItemsData,
            itemsEditMode,
            selectedItemValues
        );
        View.renderItemsPagination(
            currentItemsPage,
            currentItemsTotalPages,
            loadItems
        );
    } catch (error) {
        if (
            error.message === "Unauthorized"
            || loadId !== currentItemsLoad
        ) return;

        View.renderItemsError(error);
    }
}

document.getElementById("btnEditItems").addEventListener(
    "click",
    () => setItemsEditMode(true)
);

document.getElementById("btnCancelItemsEdit").addEventListener(
    "click",
    () => setItemsEditMode(false)
);

itemsDialog.addEventListener("cancel", event => {
    if (itemsDeletePending) event.preventDefault();
});

itemsTable.addEventListener("change", event => {
    const checkbox = event.target.closest(".feed-item-select");

    if (!checkbox || !itemsEditMode || itemsDeletePending) return;

    if (checkbox.checked) {
        selectedItemValues.add(checkbox.value);
    } else {
        selectedItemValues.delete(checkbox.value);
    }

    renderItemsEditControls();
});

document.getElementById("btnDeleteItems").addEventListener(
    "click",
    async () => {
        if (itemsDeletePending) return;

        const values = [...selectedItemValues];
        const baseVersion = currentItemsVersion;

        if (!values.length || baseVersion === null) return;

        if (!confirm(
            `Будет создана новая версия списка без ${values.length} адресов. `
            + "Текущая версия сохранится в истории. Продолжить?"
        )) return;

        itemsDeletePending = true;
        applyItemsDeletePending();

        try {
            await Data.deleteFeedListItems(
                currentItemsListId,
                values,
                baseVersion
            );

            itemsEditMode = false;
            selectedItemValues.clear();
            View.closeItemsDialog();

            alert(`Создаётся новая версия списка без ${values.length} адресов`);
            await loadLists(currentPage);
        } catch (error) {
            if (error.message !== "Unauthorized") {
                alert(`Ошибка удаления адресов: ${error.message}`);
            }
        } finally {
            itemsDeletePending = false;
            applyItemsDeletePending();
        }
    }
);

window.exportList = async (listId, format) => {
    try {
        const blob = await Data.exportFeedList(listId, format);
        View.downloadBlob(blob, `feed_list_${listId}.${format}`);
    } catch (error) {
        if (error.message !== "Unauthorized") {
            alert(`Ошибка экспорта: ${error.message}`);
        }
    }
};

window.setListStatus = async (listId, status) => {
    try {
        await Data.setFeedListStatus(listId, status);
        await loadLists(currentPage);
    } catch (error) {
        if (error.message !== "Unauthorized") {
            alert(`Ошибка: ${error.message}`);
        }
    }
};

window.deleteList = async listId => {
    const name = listsById.get(listId)?.name ?? `#${listId}`;

    if (!confirm(
        `Удалить список "${name}" безвозвратно? `
        + "Сервисы, использующие его, перестанут получать данные."
    )) return;

    try {
        try {
            await Data.deleteFeedList(listId);
        } catch (error) {
            if (
                error.status !== 409
                || error.detail?.code !== "feed_list_regularly_downloaded"
            ) {
                throw error;
            }

            const usage = error.detail.usage;
            if (!usage) throw error;

            const clients = Array.isArray(usage.client_ips)
                ? usage.client_ips.slice(0, 5).join(", ")
                : "";
            const users = Array.isArray(usage.usernames)
                ? usage.usernames.slice(0, 5).join(", ")
                : "";
            const lastDownloadAt = usage.last_download_at
                ? new Date(usage.last_download_at).toLocaleString("ru-RU")
                : "неизвестно";

            const intervalText = usage.regular_interval_days
                ? `Выгрузки повторяются каждые ${usage.regular_interval_days} дн.\n`
                : "";

            if (!confirm(
                `Список "${name}" недавно выгружался или выгружается регулярно.\n\n`
                + `За ${usage.retention_days} дн.: ${usage.request_count} выгрузок `
                + `в ${usage.download_days_count} разных дней.\n`
                + intervalText
                + `Последняя выгрузка: ${lastDownloadAt}.\n`
                + `Клиенты (${usage.client_count}): ${clients || "неизвестны"}.\n`
                + `Пользователи: ${users || "неизвестны"}.\n\n`
                + "После удаления внешние сервисы начнут получать 404.\n"
                + "Всё равно удалить список безвозвратно?"
            )) return;

            await Data.deleteFeedList(listId, true);
        }

        await loadLists(currentPage);
    } catch (error) {
        if (error.message !== "Unauthorized") {
            alert(`Ошибка удаления: ${error.message}`);
        }
    }
};


window.copyRemoteUrl = listId => {
    const list = listsById.get(listId);
    if (!list) return;

    if (hasForbiddenNameChars(list.name)) {
        alert(
            `${NAME_CHARS_ERROR}. Переименовать список нельзя, `
            + "создайте новый с корректным названием"
        );
        return;
    }

    const url =
        `${Auth.API_BASE}/remote/${encodeURIComponent(list.name)}`;

    if (View.copyText(url)) {
        alert(`Адрес скопирован: ${url}`);
    } else {
        prompt("Скопируйте адрес раздачи", url);
    }
};

window.restoreVersion = async (listId, version) => {
    const list = listsById.get(listId);
    const cached = versionsByList.get(listId);
    if (!list || !cached) return;

    const target = cached.data.find(item => item.version === version);

    if (!target) {
        alert("Список версий устарел, обновляю");
        versionsByList.delete(listId);
        refreshExpanded();
        return;
    }

    const dropped = [
        ...cached.data
            .filter(item => item.version > version)
            .map(item => item.version),
        list.current_version,
    ].sort((a, b) => a - b);

    const droppedText = dropped.length === 1
        ? `версия ${dropped[0]} будет удалена безвозвратно`
        : `версии ${dropped.join(", ")} будут удалены безвозвратно`;

    if (!confirm(
        `Версия ${version} станет актуальной, в ней ${target.item_count} `
        + `адресов вместо текущих ${list.item_count}. `
        + `Кроме того, ${droppedText}.\n\nВосстановить?`
    )) return;

    try {
        const result = await Data.restoreFeedListVersion(listId, version);

        listsById.set(listId, result);
        versionsByList.delete(listId);
        renderCurrentLists();
        refreshExpanded();

        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => loadLists(currentPage), 4000);
    } catch (error) {
        if (error.message === "Unauthorized") return;

        if (error.status === 409) {
            alert(error.message);
            await loadLists(currentPage);
            return;
        }

        alert(`Ошибка восстановления: ${error.message}`);
    }
};

window.openAppendDialog = async listId => {
    const load = ++appendLoad;
    appendListId = listId;

    View.setAppendTitle(
        listId,
        listsById.get(listId)?.name
    );

    const allowed = View.setupAppendSources(listsById.get(listId));
    View.fillAppendForm(allowed[0], null);

    const presetsLoaded = renderPresetOptions(appendRepPreset);

    View.resetAppendExcludeNote();
    View.setAppendBusy(true, "Загрузка...");
    renderExcludeOptions(appendExcludeLists, []).catch(() => {});
    View.showAppendDialog();

    try {
        const card = await Data.fetchFeedListCard(listId);

        if (load !== appendLoad || appendListId !== listId) return;

        const applied = card.source_filters;
        if (!applied || !applied.source) return;

        const appliedFilters =
            applied.filters
            ?? applied.blocked_ips_filters
            ?? applied.reputation_filters
            ?? applied;

        View.setupAppendSources(card);

        const builtFromCalc =
            applied.source === "reputation" && applied.calc;

        View.fillAppendForm(
            builtFromCalc ? "reputation_calc" : applied.source,
            appliedFilters,
            applied.calc
        );

        await presetsLoaded;
        if (load !== appendLoad || appendListId !== listId) return;

        View.selectPreset(appliedFilters?.preset);

        const appliedIds = appliedFilters?.exclude_list_ids || [];
        const keptIds = await Data.filterActiveExcludeIds(appliedIds);

        if (load !== appendLoad || appendListId !== listId) return;

        await renderExcludeOptions(appendExcludeLists, keptIds);

        if (load !== appendLoad || appendListId !== listId) return;

        View.showAppendExcludeNote(appliedIds.length - keptIds.length);
    } catch (error) {
        if (load !== appendLoad) return;

        if (error.message !== "Unauthorized") {
            alert(`Не удалось загрузить фильтры списка: ${error.message}`);
            View.closeAppendDialog();
        }
    } finally {
        if (load === appendLoad) {
            View.setAppendBusy(false);
        }
    }
};

async function submitAppend() {
    if (!confirmExcludes(appendExcludeLists)) return;

    let payload;

    try {
        payload = View.collectAppendPayload();
    } catch (error) {
        alert(error.message);
        return;
    }

    View.setAppendBusy(true);

    try {
        const result = await Data.appendFeedList(appendListId, payload);

        listsById.set(appendListId, result);
        View.closeAppendDialog();
        renderCurrentLists();
        refreshExpanded();

        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => loadLists(currentPage), 4000);
    } catch (error) {
        if (error.message === "Unauthorized") return;

        if (error.status === 409) {
            alert(error.message);
            return;
        }

        alert(`Ошибка: ${error.message}`);
    } finally {
        View.setAppendBusy(false);
    }
}

document.getElementById("btnCreateManual").addEventListener(
    "click",
    View.openCreateManualDialog
);

document.getElementById("btnConfirmCreateManual").addEventListener(
    "click",
    async () => {
        const { name, description, values } =
            View.getCreateManualForm();

        if (!name) return alert("Введите название списка");
        if (hasForbiddenNameChars(name)) return alert(NAME_CHARS_ERROR);

        View.setCreateManualBusy(true);

        try {
            const created = await Data.createFeedList({
                name,
                description,
                source_type: "manual",
                values,
            });

            alert(
                `Список "${created.name}" создаётся, `
                + "статус можно смотреть в каталоге"
            );
            View.closeCreateManualDialog();
            await loadLists(1);
        } catch (error) {
            if (error.message !== "Unauthorized") {
                alert(`Ошибка: ${error.message}`);
            }
        } finally {
            View.setCreateManualBusy(false);
        }
    }
);

document.querySelectorAll('input[name="appendSource"]').forEach(radio => {
    radio.addEventListener(
        "change",
        () => View.showAppendSource(radio.value)
    );
});

document.getElementById("btnConfirmAppend").addEventListener(
    "click",
    submitAppend
);

searchInput.addEventListener("input", () => {
    resetIpSearch();
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => loadLists(1), 300);
});

showArchived.addEventListener("change", () => {
    resetIpSearch();
    loadLists(1);
});

ipSearchInput.addEventListener("input", () => {
    clearTimeout(ipSearchDebounce);
    const ip = ipSearchInput.value.trim();

    if (!ip) {
        showCatalog("");
        return;
    }

    if (IP_REGEX.test(ip)) {
        ipSearchDebounce = setTimeout(() => searchIp(ip), 500);
    } else if (!ipResultsShown) {
        View.setIpNote("");
    }
});

await loadLists();

const listParam = Number(
    new URLSearchParams(window.location.search).get("list")
);

if (Number.isSafeInteger(listParam) && listParam > 0) {
    await window.openListItems(listParam);
}

if (window.location.search) {
    history.replaceState(null, "", window.location.pathname);
}
