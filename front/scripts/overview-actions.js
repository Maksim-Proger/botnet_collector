import * as data from './events-data.js';
import {
    confirmExcludes,
    getCheckedExcludeIds,
    renderExcludeOptions,
} from './feed_lists_api.js';

const byId = id => document.getElementById(id);

export function initOverviewActions() {
    initDgAction();
    initUploadAction();
    initExportAction();
}

function initDgAction() {
    byId("btnDG").addEventListener("click", () => {
        byId("dgFilterDialog").showModal();
    });

    byId("btnApplyDGFilters").addEventListener("click", async () => {
        byId("dgFilterDialog").close();

        const payload = {
            name: byId("dgName").value.trim(),
            filter_expired: byId("dgFilterExpired").checked,
            data: {
                id: byId("dgId").value.trim(),
            },
        };

        try {
            const result = await data.requestDG(payload);

            if (result.ok) {
                alert(`Запрос для профиля "${payload.name}" успешно отправлен в очередь.`);
            } else {
                alert(`Ошибка при отправке запроса: ${result.detail}`);
            }
        } catch (e) {
            console.error("DG Request Error:", e);
            if (e.message !== "Unauthorized") {
                alert("Не удалось отправить запрос в DG. Проверьте соединение с сервером.");
            }
        }
    });
}

function initUploadAction() {
    byId("btnUpload").addEventListener("click", () => {
        byId("uploadSource").value = "";
        byId("uploadProfile").value = "";
        byId("uploadDialog").showModal();
    });

    document.querySelectorAll('input[name="uploadFormat"]').forEach(radio => {
        radio.addEventListener("change", () => {
            const input = byId("fileInput");
            input.value = "";
            input.accept = radio.value === "xlsx" ? ".xlsx" : ".txt";
        });
    });

    byId("btnUploadFile").addEventListener("click", async () => {
        const file = byId("fileInput").files[0];
        const source = byId("uploadSource").value.trim();
        const profile = byId("uploadProfile").value.trim();

        if (!file) {
            alert("Выберите файл");
            return;
        }

        try {
            const parsed = await data.parseRecordsFile(file);

            if (parsed.records.length === 0) {
                alert(`В файле не найдено корректных данных, пропущено строк: ${parsed.skipped}`);
                return;
            }

            const sent = await data.sendRecords({
                source,
                profile,
                records: parsed.records,
            });

            if (sent) {
                alert(`Принято строк: ${parsed.records.length}, пропущено строк: ${parsed.skipped}`);
                byId("uploadDialog").close();
                byId("fileInput").value = "";
            } else {
                alert("Ошибка при отправке данных на сервер");
            }
        } catch (e) {
            console.error("Ошибка парсинга:", e);
            if (e.message !== "Unauthorized") {
                alert("Ошибка обработки файла");
            }
        }
    });
}

function initExportAction() {
    const exportExcludeLists = byId("exportExcludeLists");

    function checkExportPeriod() {
        const { dateFrom, dateTo } = readFilterForm("exportFilter");
        const tooLong = data.isExportPeriodTooLong(dateFrom, dateTo);

        byId("exportPeriodWarning").classList.toggle("is-hidden", !tooLong);
        byId("btnConfirmExport").disabled = tooLong;

        return !tooLong;
    }

    [
        "exportFilterDateFrom",
        "exportFilterDateTo",
        "exportFilterTimeFrom",
        "exportFilterTimeTo",
    ].forEach(id => {
        byId(id).addEventListener("change", checkExportPeriod);
    });

    byId("btnExport").addEventListener("click", () => {
        byId("exportDialog").showModal();
        renderExcludeOptions(
            exportExcludeLists,
            getCheckedExcludeIds(exportExcludeLists)
        ).catch(() => {});
    });

    byId("btnConfirmExport").addEventListener("click", async () => {
        if (!checkExportPeriod()) return;
        if (!confirmExcludes(exportExcludeLists)) return;

        const format = document.querySelector(
            'input[name="exportFormat"]:checked'
        ).value;
        const uniqueIPs = byId("exportUniqueIPs").checked;
        const onlyIPField = byId("exportOnlyIPField").checked;

        const filters = {
            ...data.buildFilters(readFilterForm("exportFilter")),
            unique_ips: uniqueIPs,
            exclude_list_ids: getCheckedExcludeIds(exportExcludeLists),
        };

        setExportButton(true, "Загрузка...");

        try {
            const rows = await data.exportEvents(filters);

            if (!rows.length) {
                alert("По заданным фильтрам данных не найдено.");
                return;
            }

            downloadRows(
                onlyIPField
                    ? rows.map(row => ({ ip_address: row.ip_address }))
                    : rows,
                format,
                !onlyIPField
            );
            byId("exportDialog").close();
        } catch (e) {
            if (e.message !== "Unauthorized") {
                alert(`Ошибка экспорта: ${e.message}`);
            }
        } finally {
            setExportButton(false, "Экспорт");
        }
    });
}

function readFilterForm(prefix) {
    return {
        date: byId(`${prefix}Date`).value,
        dateFrom: byId(`${prefix}DateFrom`).value,
        timeFrom: byId(`${prefix}TimeFrom`).value,
        dateTo: byId(`${prefix}DateTo`).value,
        timeTo: byId(`${prefix}TimeTo`).value,
        ip: byId(`${prefix}IP`).value,
        source: byId(`${prefix}Source`).value,
        profile: byId(`${prefix}Profile`).value,
    };
}

function setExportButton(disabled, text) {
    const button = byId("btnConfirmExport");
    button.disabled = disabled;
    button.textContent = text;
}

function downloadRows(rows, format, withHeader = true) {
    if (format === "xlsx") {
        const worksheet = XLSX.utils.json_to_sheet(rows);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "BlockedIPs");
        XLSX.writeFile(workbook, "export.xlsx");
        return;
    }

    const headers = Object.keys(rows[0]).join("\t");
    const lines = rows.map(
        row => Object.values(row).map(value => value ?? "").join("\t")
    );
    const output = withHeader ? [headers, ...lines] : lines;

    const blob = new Blob(
        [output.join("\n")],
        { type: "text/plain" }
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "export.txt";
    link.click();
    URL.revokeObjectURL(url);
}
