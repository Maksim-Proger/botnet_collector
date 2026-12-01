import * as Auth from './auth.js';
import { requireAuthOrRedirect, initProfilePanel } from './app_shell.js';
import * as Data from './manual_reputation-data.js';
import * as View from './manual_reputation-view.js';

const LOGIN_PAGE = '/templates/new_index.html';
const PAGE_SIZE = 50;
const ITEMS_PAGE_SIZE = 100;

let currentPage = 1;
let currentItemsCalcId = null;
let refreshTimer = null;

const calcsById = new Map();

Auth.setSessionExpiredHandler(() => window.location.replace(LOGIN_PAGE));
requireAuthOrRedirect();

initProfilePanel({
    onLogout: async () => {
        await Auth.logout();
        window.location.replace(LOGIN_PAGE);
    },
});

async function loadCalcs(page = 1) {
    currentPage = page;
    View.showLoading();

    try {
        const result = await Data.fetchCalcs(page, PAGE_SIZE);
        const calcs = result.data || [];

        if (!calcs.length && page > 1) {
            await loadCalcs(page - 1);
            return;
        }

        calcsById.clear();
        calcs.forEach(calc => calcsById.set(calc.id, calc));

        View.renderCalcs(calcs);
        View.renderPagination(
            result.page || 1,
            result.total_pages || 1,
            loadCalcs
        );

        clearTimeout(refreshTimer);

        if (calcs.some(calc => calc.status === "building")) {
            refreshTimer = setTimeout(
                () => loadCalcs(currentPage),
                4000
            );
        }
    } catch (error) {
        if (error.message === "Unauthorized") return;
        View.renderError(error);
    }
}

window.openCalcItems = async calcId => {
    currentItemsCalcId = calcId;
    View.openItemsDialog(calcId, calcsById.get(calcId));
    await loadItems(1);
};

async function loadItems(page) {
    try {
        const result = await Data.fetchCalcRows(
            currentItemsCalcId,
            page,
            ITEMS_PAGE_SIZE
        );

        View.renderItems(result, page, loadItems);
    } catch (error) {
        if (error.message === "Unauthorized") return;
        View.renderItemsError(error);
    }
}

window.deleteCalc = async calcId => {
    const calc = calcsById.get(calcId);
    const target = calc
        ? ` (${calc.source}, профиль: ${calc.profile || "все"})`
        : "";

    if (!confirm(`Удалить расчёт #${calcId}${target} безвозвратно?`)) {
        return;
    }

    try {
        await Data.deleteCalc(calcId);
    } catch (error) {
        if (error.message === "Unauthorized") return;
        alert(`Ошибка: ${error.message}`);
    }

    await loadCalcs(currentPage);
};

document.getElementById("btnCreateCalc").addEventListener(
    "click",
    View.openCreateDialog
);

document.getElementById("btnConfirmCreateCalc").addEventListener(
    "click",
    async () => {
        const { source, profile } = View.getCreateForm();
        View.setCreateBusy(true);

        try {
            await Data.createCalc(source, profile);
            View.closeCreateDialog();
            await loadCalcs(1);
        } catch (error) {
            if (error.message !== "Unauthorized") {
                alert(`Ошибка: ${error.message}`);
            }
        } finally {
            View.setCreateBusy(false);
        }
    }
);

loadCalcs();
