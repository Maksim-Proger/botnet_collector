import * as Auth from './auth.js';
import { initProfilePanel, refreshCurrentUser } from './app_shell.js';
import {
    renderExcludeOptions,
    getCheckedExcludeIds,
    confirmExcludes,
    createFeedList,
    hasForbiddenNameChars,
    NAME_CHARS_ERROR,
} from './feed_lists_api.js';
import * as data from './events-data.js';
import * as view from './events-view.js';

const chExcludeLists = document.getElementById("chExcludeLists");
const exportExcludeLists = document.getElementById("exportExcludeLists");

const state = {
    filters: {},
    page: 1,
    totalPages: 1,
    searchId: null,
    load: 0,
};

Auth.setSessionExpiredHandler(logout);
initProfilePanel({ onLogout: logout });

if (Auth.isAuthenticated()) {
    openApp();
} else {
    logout();
}

function openApp() {
    view.showApp();
    refreshCurrentUser();
    const params = new URLSearchParams(window.location.search);
    view.fillFilterForm("filter", {
        period: data.periodFromParams(params) || data.lastDayPeriod(),
        source: params.get("source"),
    });
    if (window.location.search) history.replaceState(null, "", window.location.pathname);
    applyFilters();
}

async function logout() {
    view.showLogin();
    await Auth.logout();
}

function applyFilters() {
    state.filters = {
        ...data.buildFilters(view.readFilterForm("filter")),
        exclude_list_ids: getCheckedExcludeIds(chExcludeLists),
    };
    state.searchId = null;
    loadEvents(1);
}

async function loadEvents(page) {
    const load = ++state.load;
    view.renderLoading(state.filters);
    state.page = page;
    try {
        const result = await data.readEvents({ filters: state.filters, searchId: state.searchId, page });
        if (load !== state.load) return;
        state.searchId = result.searchId;
        if (result.totalPages != null) state.totalPages = result.totalPages;
        view.renderEvents({
            rows: result.rows,
            page: result.page,
            totalPages: state.totalPages,
            total: result.total,
            filters: state.filters,
            onPage: goToPage,
        });
    } catch (e) {
        if (e.message === "Unauthorized" || load !== state.load) return;
        if (e.message.includes("Списки не найдены")) state.filters.exclude_list_ids = [];
        view.renderError(e.message);
    }
}

function goToPage(page) {
    view.scrollToTop();
    loadEvents(page);
}

document.querySelector(".login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const { login, password } = view.readLoginForm();
    try {
        const success = await Auth.login(login, password);
        if (success) {
            openApp();
            view.resetLoginForm();
        } else {
            view.showMessage("Ошибка: Неверный логин или пароль");
        }
    } catch (err) {
        console.error(err);
        view.showMessage("Сервер недоступен");
    }
});

document.getElementById("btnCH").addEventListener("click", () => {
    view.openDialog("rchFilterDialog");
    renderExcludeOptions(chExcludeLists, state.filters.exclude_list_ids || []).catch(() => {});
});

document.getElementById("btnApplyFilters").addEventListener("click", () => {
    if (!confirmExcludes(chExcludeLists)) return;
    view.closeDialog("rchFilterDialog");
    applyFilters();
});

document.getElementById("btnDG").addEventListener("click", () => view.openDialog("dgFilterDialog"));

document.getElementById("btnApplyDGFilters").addEventListener("click", async () => {
    view.closeDialog("dgFilterDialog");
    const payload = view.readDGForm();
    try {
        const result = await data.requestDG(payload);
        if (result.ok) {
            view.showMessage(`Запрос для профиля "${payload.name}" успешно отправлен в очередь.`);
        } else {
            view.showMessage(`Ошибка при отправке запроса: ${result.detail}`);
        }
    } catch (e) {
        console.error("DG Request Error:", e);
        if (e.message !== "Unauthorized") {
            view.showMessage("Не удалось отправить запрос в DG. Проверьте соединение с сервером.");
        }
    }
});

document.getElementById("btnUpload").addEventListener("click", () => {
    view.resetUploadForm();
    view.openDialog("uploadDialog");
});

document.querySelectorAll('input[name="uploadFormat"]').forEach(radio => {
    radio.addEventListener("change", () => view.setUploadFormat(radio.value));
});

document.getElementById("btnUploadFile").addEventListener("click", async () => {
    const { file, source, profile } = view.readUploadForm();
    if (!file) return view.showMessage("Выберите файл");

    try {
        const parsed = await data.parseRecordsFile(file);
        if (parsed.records.length === 0) {
            return view.showMessage(`В файле не найдено корректных данных, пропущено строк: ${parsed.skipped}`);
        }

        const sent = await data.sendRecords({ source, profile, records: parsed.records });
        if (sent) {
            view.showMessage(`Принято строк: ${parsed.records.length}, пропущено: ${parsed.skipped}`);
            view.closeDialog("uploadDialog");
            view.clearUploadFile();
        } else {
            view.showMessage("Ошибка при отправке данных на сервер");
        }
    } catch (err) {
        console.error("Ошибка парсинга:", err);
        if (err.message !== "Unauthorized") view.showMessage("Ошибка обработки файла");
    }
});

function checkExportPeriod() {
    const { dateFrom, dateTo } = view.readFilterForm("exportFilter");
    const tooLong = data.isExportPeriodTooLong(dateFrom, dateTo);
    view.setExportPeriodWarning(tooLong);
    return !tooLong;
}

["exportFilterDateFrom", "exportFilterDateTo", "exportFilterTimeFrom", "exportFilterTimeTo"].forEach(id => {
    document.getElementById(id).addEventListener("change", checkExportPeriod);
});

document.getElementById("btnExport").addEventListener("click", () => {
    view.openDialog("exportDialog");
    renderExcludeOptions(exportExcludeLists, getCheckedExcludeIds(exportExcludeLists)).catch(() => {});
});

document.getElementById("btnConfirmExport").addEventListener("click", async () => {
    if (!checkExportPeriod()) return;
    if (!confirmExcludes(exportExcludeLists)) return;

    const { format, uniqueIPs, onlyIPField } = view.readExportOptions();
    const filters = {
        ...data.buildFilters(view.readFilterForm("exportFilter")),
        unique_ips: uniqueIPs,
        exclude_list_ids: getCheckedExcludeIds(exportExcludeLists),
    };

    view.setButton("btnConfirmExport", true, "Загрузка...");
    try {
        const rows = await data.exportEvents(filters);
        if (!rows.length) {
            view.showMessage("По заданным фильтрам данных не найдено.");
            return;
        }
        view.downloadRows(onlyIPField ? rows.map(row => ({ ip_address: row.ip_address })) : rows, format);
        view.closeDialog("exportDialog");
    } catch (e) {
        if (e.message !== "Unauthorized") view.showMessage(`Ошибка экспорта: ${e.message}`);
    } finally {
        view.setButton("btnConfirmExport", false, "Экспорт");
    }
});

document.getElementById("btnSaveList").addEventListener("click", () => {
    view.resetListForm();
    view.fillFilterForm("saveList", state.filters);
    view.openDialog("saveListDialog");
});

document.getElementById("btnConfirmSaveList").addEventListener("click", async () => {
    const { name, description } = view.readListForm();
    if (!name) return view.showMessage("Введите название списка");
    if (hasForbiddenNameChars(name)) return view.showMessage(NAME_CHARS_ERROR);

    view.setButton("btnConfirmSaveList", true, "Сохранение...");
    try {
        const created = await createFeedList({
            name,
            description,
            source_type: "blocked_ips",
            blocked_ips_filters: {
                ...data.buildFilters(view.readFilterForm("saveList")),
                exclude_list_ids: state.filters.exclude_list_ids || [],
                unique_ips: true,
            },
        });
        view.showMessage(`Список "${created.name}" создаётся в фоне, статус можно смотреть в каталоге фид-листов`);
        view.closeDialog("saveListDialog");
    } catch (e) {
        if (e.message !== "Unauthorized") view.showMessage(`Ошибка: ${e.message}`);
    } finally {
        view.setButton("btnConfirmSaveList", false, "Сохранить");
    }
});
