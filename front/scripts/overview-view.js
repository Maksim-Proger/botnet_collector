import { escapeHtml } from './feed_lists_api.js';

const content = document.getElementById("overviewContent");
const periodMeta = document.getElementById("overviewPeriod");

const PRESET_LABELS = { general: "Общий рейтинг", ru: "Россия", not_ru: "Вне России", cis: "СНГ" };
const LEADER_LABELS = { general: "Общий", ru: "Россия", not_ru: "Вне России", cis: "СНГ" };
const RISK_LABELS = { critical: "Критический", high: "Высокий", bad: "Плохой", suspicious: "Подозрительный" };
const GEO_RISK_LABELS = { highplus: "Высокий и критический", ...RISK_LABELS };
const RISK_COLORS = { critical: "#b63850", high: "#c95732", bad: "#b57c16", suspicious: "#087f80" };
const SERIES = {
    data: { label: "Запросы данных", color: "#4c6491" },
    feeds: { label: "Запросы фид-листов", color: "#008382" },
    deliveries: { label: "Завершённые выдачи", color: "#3d7855" },
};
const FONT = "Manrope, Arial, sans-serif";
const TEAL = "#008382";
const GRID_COLOR = "#E2E8F0";
const AXIS_COLOR = "#4A5568";
const RANK_VISIBLE = 5;
const ORIGIN_VISIBLE = 3;

const regions = new Intl.DisplayNames(["ru"], { type: "region" });
let charts = [];

window.addEventListener("resize", () => charts.forEach(chart => chart.resize()));

function formatNumber(value) {
    return value == null ? "-" : value.toLocaleString("ru-RU");
}

function formatTime(value) {
    return new Date(value).toLocaleTimeString("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "UTC",
    });
}

function formatDate(value) {
    return new Date(value).toLocaleDateString("ru-RU", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
    });
}

function formatDay(value) {
    return new Date(value).toLocaleDateString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        timeZone: "UTC",
    });
}

function formatRange(start, end) {
    return `с ${formatDate(start)} ${formatTime(start)} по ${formatDate(end)} ${formatTime(end)}`;
}

function bucketLabel(bucket, period) {
    return period === "24h" ? formatTime(bucket.start) : formatDay(bucket.start);
}

function regionName(code) {
    return /^[A-Z]{2}$/.test(code) ? regions.of(code) : code;
}

function changeText(current, previous) {
    if (!previous || current === previous) return "";
    const ratio = (Math.abs(current - previous) / previous)
        .toLocaleString("ru-RU", { style: "percent", maximumFractionDigits: 1 });
    return `На ${ratio} ${current > previous ? "больше" : "меньше"}`;
}

function utcDateTime(value) {
    const date = new Date(value);
    const pad = number => String(number).padStart(2, "0");

    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} `
        + `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function eventsUrl(start, end, source) {
    const params = new URLSearchParams({
        from: utcDateTime(start),
        to: utcDateTime(Date.parse(end) - 1000),
    });

    if (source) params.set("source", source);
    return `/templates/events.html?${params}`;
}

function reputationUrl(params) {
    return `/templates/reputation.html?${new URLSearchParams(params)}`;
}

function feedUrl(id) {
    return `/templates/feed_lists.html?list=${id}`;
}

function link(href, text) {
    return `<a class="overview-link" href="${escapeHtml(href)}">${text}</a>`;
}

function options(labels, selected) {
    return Object.entries(labels).map(([value, label]) =>
        `<option value="${value}" ${value === selected ? "selected" : ""}>${label}</option>`).join("");
}

function legend() {
    return `<div class="overview-legend">
        <span class="overview-legend__current">Сейчас</span><span>Прошлый период</span>
    </div>`;
}

function pairBars(current, previous, max) {
    return `<div class="pair-bars">
        ${[current, previous].map((value, index) => `<span class="pair-bars__row ${index === 0 ? "is-current" : ""}">
            <span class="pair-bars__track"><i style="width:${(value || 0) / max * 100}%"></i></span>
            <strong>${formatNumber(value)}</strong>
        </span>`).join("")}
    </div>`;
}

function summaryPanel(summary, period) {
    const peak = summary.peak;
    const peakLabel = period === "24h"
        ? `${formatDate(peak.start)}, ${formatTime(peak.start)}-${formatTime(peak.end)}`
        : formatRange(peak.start, peak.end);
    const movement = summary.movement
        ? `<p class="summary__note">Вошли ${formatNumber(summary.movement.entered)} · Выбыли ${formatNumber(summary.movement.left)}</p>`
        : "";
    return `<section class="overview-panel overview-wide summary">
        <div class="summary__metric">
            <h3>События <span class="summary__change">${changeText(summary.events, summary.previousEvents)}</span></h3>
            <div class="summary__value"><strong>${formatNumber(summary.events)}</strong>
                <span>Было <b>${formatNumber(summary.previousEvents)}</b></span></div>
            <p class="summary__note">${link(eventsUrl(peak.start, peak.end), `Пик ${formatNumber(peak.events)} · ${peakLabel}`)}</p>
        </div>
        <div class="summary__metric">
            <h3>Уникальные IP <span class="summary__change">${changeText(summary.unique, summary.previousUnique)}</span></h3>
            <div class="summary__value"><strong>${formatNumber(summary.unique)}</strong>
                <span>Было <b>${formatNumber(summary.previousUnique)}</b></span></div>
            <p class="summary__note">${formatNumber(summary.newIps)} не было в прошлом периоде</p>
        </div>
        <div class="summary__metric">
            <h3>${link(reputationUrl({ preset: "general", risk: "highplus" }), "Высокий и критический риск")}</h3>
            <div class="summary__value"><strong>${formatNumber(summary.highPlus)}</strong>
                <span>Было <b>${formatNumber(summary.previousHighPlus)}</b></span></div>
            <p class="summary__note">Высокий ${formatNumber(summary.high)} · Критический ${formatNumber(summary.critical)}</p>
            ${movement}
        </div>
    </section>`;
}

function activityPanel(metric, lastSeen) {
    return `<section class="overview-panel">
        <div class="overview-panel__head">
            <h3>Динамика наблюдений</h3>
            <div class="overview-switch">
                <button type="button" class="header-action ${metric === "events" ? "is-active" : ""}" data-metric="events">События</button>
                <button type="button" class="header-action ${metric === "ip" ? "is-active" : ""}" data-metric="ip">IP</button>
            </div>
        </div>
        <p class="overview-panel__meta">${lastSeen
            ? `Последнее событие в ${formatTime(lastSeen)}`
            : "События ещё не зафиксированы"}</p>
        <div class="overview-chart overview-chart--activity" id="activityChart"></div>
    </section>`;
}

function riskPanel(levels, preset) {
    const rows = levels.rows.map(row => `<tr>
        <td><span class="risk-key" style="background:${RISK_COLORS[row.risk]}"></span>
            ${link(reputationUrl({ preset, risk: row.risk }), RISK_LABELS[row.risk])}</td>
        <td class="numeric">${formatNumber(row.count)}</td>
        <td class="numeric">${formatNumber(row.previous)}</td>
    </tr>`).join("");
    return `<section class="overview-panel">
        <div class="overview-panel__head">
            <h3>Уровни риска</h3>
            <select class="header-select" id="distributionPreset">${options(PRESET_LABELS, preset)}</select>
        </div>
        <div class="risk-composition">
            <div class="risk-donut">
                <div class="overview-chart overview-chart--donut" id="riskChart"></div>
                <div class="risk-donut__label"><strong>${formatNumber(levels.total)}</strong><span>IP</span></div>
            </div>
            <table class="overview-table">
                <thead><tr><th>Уровень</th><th class="numeric">${levels.time ? formatTime(levels.time) : "Сейчас"}</th>
                    <th class="numeric">Было</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>
        </div>
    </section>`;
}

function leaderCell(group, preset, key, label) {
    if (!group) return "-";
    return `${link(reputationUrl({ preset, risk: "highplus", [key]: group.id }), escapeHtml(label))}
        <span class="overview-note">${formatNumber(group.count)} IP</span>`;
}

function leadersPanel(leaders) {
    const rows = leaders.rows.map(row => `<tr>
        <td>${LEADER_LABELS[row.preset]}</td>
        <td class="numeric">${link(reputationUrl({ preset: row.preset, risk: "highplus" }), formatNumber(row.total))}</td>
        <td>${leaderCell(row.country, row.preset, "country", row.country && regionName(row.country.id))}</td>
        <td>${leaderCell(row.network, row.preset, "asn", row.network && "AS" + row.network.id)}</td>
    </tr>`).join("");
    return `<section class="overview-panel">
        <div class="overview-panel__head">
            <h3>Лидеры по риску</h3>
            <button type="button" class="overview-link overview-link--button" data-geo-all>Все страны и сети</button>
        </div>
        <p class="overview-panel__meta">Высокий и критический риск${leaders.time ? " · " + formatTime(leaders.time) : ""}</p>
        <table class="overview-table">
            <thead><tr><th>Группа</th><th class="numeric">IP</th><th>Страна</th><th>Сеть</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>
    </section>`;
}

function requestsPanel(requests) {
    return `<section class="overview-panel">
        <div class="overview-panel__head"><h3>Внешние обращения</h3></div>
        ${requests.map(row => `<div class="request-series">
            <div class="request-series__title">
                <span class="request-series__key" style="background:${SERIES[row.series].color}"></span>
                <span>${SERIES[row.series].label}</span>
                <strong>${formatNumber(row.total)}</strong>
            </div>
            <div class="overview-chart ${row.series === "deliveries" ? "overview-chart--series-axis" : "overview-chart--series"}"
                id="requestChart-${row.series}"></div>
        </div>`).join("")}
    </section>`;
}

function detailPanel(detail) {
    if (!detail) return "";
    const isDelivery = detail.series === "deliveries";
    const rows = detail.rows.map(row => `<tr>
        <td>${row.name ? link(feedUrl(row.id), escapeHtml(row.name)) : "Прочие имена"}</td>
        <td class="numeric">${formatNumber(row.count)}</td>
        ${isDelivery ? `<td class="numeric">${formatNumber(row.items)}</td>` : ""}
    </tr>`).join("");
    let table = "";
    if (rows) {
        table = `<table class="overview-table">
            <thead><tr><th>Фид-лист</th><th class="numeric">${isDelivery ? "Выдачи" : "Запросы"}</th>
                ${isDelivery ? '<th class="numeric">Передано элементов</th>' : ""}</tr></thead>
            <tbody>${rows}</tbody>
        </table>`;
    } else if (detail.series !== "data") {
        table = '<p class="overview-empty">За этот интервал обращений не было.</p>';
    }
    return `<section class="overview-panel overview-wide" id="requestDetail">
        <div class="overview-panel__head">
            <h3>${SERIES[detail.series].label} · ${formatNumber(detail.total)}</h3>
            <button type="button" class="secondary-button" data-detail-close>Закрыть</button>
        </div>
        <p class="overview-panel__meta">${formatRange(detail.start, detail.end)}</p>
        ${table}
    </section>`;
}

function moreButton(kind) {
    const label = kind === "country" ? "Ещё страны" : "Ещё сети";
    return `<button type="button" class="overview-link overview-link--button" data-rank-more data-label="${label}">${label}</button>`;
}

function originRanking(items, kind) {
    if (!items.length) {
        return `<div class="origin-ranking"><h4>${kind === "country" ? "Страны" : "Сети"}</h4>
            <p class="overview-empty">За период данных нет.</p></div>`;
    }
    const max = Math.max(1, ...items.flatMap(row => [row.events, row.previousEvents]));
    const rows = items.map((row, index) => {
        const label = kind === "country" ? regionName(row.id) : (row.name || "AS" + row.id);
        const note = kind === "asn" && row.name ? `<span class="overview-note">AS${row.id}</span>` : "";
        return `<tr class="${index >= ORIGIN_VISIBLE ? "rank-extra" : ""}">
            <td><strong>${escapeHtml(label)}</strong>${note}</td>
            <td class="origin-events">${pairBars(row.events, row.previousEvents, max)}</td>
            <td class="numeric">${formatNumber(row.unique)}</td>
        </tr>`;
    }).join("");
    const more = items.length > ORIGIN_VISIBLE ? moreButton(kind) : "";
    return `<div class="origin-ranking">
        <h4>${kind === "country" ? "Страны" : "Сети"}</h4>
        <table class="overview-table">
            <thead><tr><th>${kind === "country" ? "Страна" : "Сеть"}</th><th>События</th>
                <th class="numeric">Уникальные IP</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>
        ${more}
    </div>`;
}

function originsPanel(observations) {
    return `<section class="overview-panel overview-wide">
        <div class="overview-panel__head"><h3>География событий</h3>${legend()}</div>
        <div class="overview-columns">
            ${originRanking(observations?.countries || [], "country")}
            ${originRanking(observations?.networks || [], "asn")}
        </div>
    </section>`;
}

function geoRanking(items, total, kind, preset, risk) {
    const title = kind === "country" ? "Страны" : "Сети";
    if (!items.length) {
        return `<div class="geo-rank"><h4>${title}</h4><p class="overview-empty">Для этой выборки данных нет.</p></div>`;
    }
    const max = items[0].count;
    const row = (item, index) => {
        const label = kind === "country" ? regionName(item.id) : (item.name || "AS" + item.id);
        const params = { preset, [kind]: item.id };
        if (risk) params.risk = risk;
        return `<li class="${index >= RANK_VISIBLE ? "rank-extra" : ""}"><a class="geo-rank__row" href="${escapeHtml(reputationUrl(params))}">
            <span class="geo-rank__name"><strong>${escapeHtml(label)}</strong>
                ${kind === "asn" && item.name ? `<span class="overview-note">AS${item.id}</span>` : ""}</span>
            <span class="geo-rank__value">${formatNumber(item.count)} IP</span>
            <span class="geo-rank__track"><span style="width:${item.count / max * 100}%"></span></span>
        </a></li>`;
    };
    const more = items.length > RANK_VISIBLE ? moreButton(kind) : "";
    const cut = total > items.length
        ? `<li class="rank-extra overview-note">Показаны первые ${items.length} из ${formatNumber(total)}</li>`
        : "";
    return `<div class="geo-rank">
        <h4>${title}</h4>
        <ol class="geo-rank__list">${items.map(row).join("")}${cut}</ol>
        ${more}
    </div>`;
}

function geographyPanel(geography, preset, risk) {
    return `<section class="overview-panel overview-wide" id="geography">
        <div class="overview-panel__head">
            <h3>География рейтинга</h3>
            <div class="geo-controls">
                <label>Группа <select class="header-select" id="geoPreset">${options(PRESET_LABELS, preset)}</select></label>
                <label>Уровень риска <select class="header-select" id="geoRisk">
                    <option value="" ${risk ? "" : "selected"}>Все уровни</option>${options(GEO_RISK_LABELS, risk)}
                </select></label>
            </div>
        </div>
        <div class="overview-columns">
            ${geoRanking(geography.countries, geography.countryTotal, "country", preset, risk)}
            ${geoRanking(geography.networks, geography.networkTotal, "asn", preset, risk)}
        </div>
    </section>`;
}

function feedsPanel(feeds) {
    const rows = feeds.map(feed => `<tr>
        <td>${link(feedUrl(feed.id), escapeHtml(feed.name))}
            <span class="overview-note">${formatDate(feed.updatedAt)}, ${formatTime(feed.updatedAt)}</span></td>
        <td class="numeric">${formatNumber(feed.requests)}</td>
        <td class="numeric">${formatNumber(feed.deliveries)}</td>
        <td class="numeric">${formatNumber(feed.items)}</td>
        <td class="numeric">${feed.version ? "v" + feed.version : "-"}</td>
    </tr>`).join("");
    return `<section class="overview-panel">
        <div class="overview-panel__head">
            <h3>Востребованные фид-листы</h3>
            ${link("/templates/feed_lists.html", "Все фид-листы")}
        </div>
        ${rows ? `<table class="overview-table">
            <thead><tr><th>Список</th><th class="numeric">Запросы</th><th class="numeric">Выдачи</th>
                <th class="numeric">Элементы</th><th class="numeric">Версия</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>` : '<p class="overview-empty">За этот период списки из каталога не запрашивали.</p>'}
    </section>`;
}

function sourcesPanel(sources, range) {
    const max = Math.max(1, ...sources.flatMap(row => [row.events, row.previousEvents]));
    const rows = sources.map(row => `<tr>
        <td>${row.source ? link(eventsUrl(range.start, range.end, row.source), escapeHtml(row.source)) : "Источник не указан"}</td>
        <td class="numeric">${formatNumber(row.unique)}</td>
        <td>${pairBars(row.events, row.previousEvents, max)}</td>
    </tr>`).join("");
    return `<section class="overview-panel">
        <div class="overview-panel__head"><h3>Источники событий</h3>${legend()}</div>
        ${rows ? `<table class="overview-table">
            <thead><tr><th>Источник</th><th class="numeric">Уникальные IP</th><th>События</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>` : '<p class="overview-empty">За период данных нет.</p>'}
    </section>`;
}

function disposeCharts() {
    charts.forEach(chart => chart.dispose());
    charts = [];
}

function createChart(id, option) {
    const chart = echarts.init(document.getElementById(id));
    chart.setOption(option);
    charts.push(chart);
    return chart;
}

function onBucketClick(chart, handler) {
    chart.getZr().on("click", event => {
        const point = [event.offsetX, event.offsetY];
        if (!chart.containPixel("grid", point)) return;
        const index = Math.round(chart.convertFromPixel({ gridIndex: 0 }, point)[0]);
        handler(index);
    });
    chart.getZr().setCursorStyle("pointer");
}

function lineOption({ labels, values, color, area, showAxis, splitNumber, marked }) {
    return {
        animation: false,
        grid: { left: 52, right: 12, top: 8, bottom: showAxis ? 24 : 6 },
        tooltip: {
            confine: true,
            trigger: "axis",
            formatter: params => `${labels[params[0].dataIndex]} · ${formatNumber(params[0].value)}`,
            textStyle: { fontFamily: FONT, fontSize: 12 },
        },
        xAxis: {
            type: "category",
            data: labels,
            boundaryGap: false,
            axisTick: { show: false },
            axisLine: { lineStyle: { color: GRID_COLOR } },
            axisLabel: { show: showAxis, color: AXIS_COLOR, fontSize: 11, fontFamily: FONT },
        },
        yAxis: {
            type: "value",
            splitNumber,
            axisLabel: { color: AXIS_COLOR, fontSize: 11, fontFamily: FONT, formatter: value => formatNumber(value) },
            splitLine: { lineStyle: { color: GRID_COLOR } },
        },
        series: [{
            type: "line",
            data: values,
            symbol: "circle",
            symbolSize: 7,
            showSymbol: false,
            lineStyle: { width: area ? 2 : 1.6, color },
            itemStyle: { color },
            areaStyle: area ? { color, opacity: 0.1 } : undefined,
            markPoint: marked == null ? undefined : {
                symbol: "circle",
                symbolSize: 9,
                label: { show: false },
                itemStyle: { color },
                data: [{ coord: [marked, values[marked]] }],
            },
        }],
    };
}

function renderCharts(model, handlers) {
    const labels = model.activity.map(bucket => bucketLabel(bucket, model.period));
    const values = model.activity.map(bucket => bucket.value);
    const peak = values.indexOf(Math.max(...values));
    const activityChart = createChart("activityChart", lineOption({
        labels, values, color: TEAL, area: true, showAxis: true, splitNumber: 4,
        marked: model.metric === "events" && values[peak] > 0 ? peak : null,
    }));
    if (model.metric === "events") {
        onBucketClick(activityChart, index => {
            const bucket = model.activity[index];
            if (bucket) window.location.href = eventsUrl(bucket.start, bucket.end);
        });
    }

    model.requests.forEach(row => {
        const chart = createChart(`requestChart-${row.series}`, lineOption({
            labels, values: row.values, color: SERIES[row.series].color, area: false,
            showAxis: row.series === "deliveries", splitNumber: 2,
            marked: model.detail?.series === row.series ? model.detail.index : null,
        }));
        onBucketClick(chart, index => {
            if (index >= 0 && index < row.values.length) handlers.onRequestPoint(row.series, index);
        });
    });

    const pieData = model.riskLevels.rows.filter(row => row.count > 0).map(row => ({
        name: RISK_LABELS[row.risk], value: row.count, itemStyle: { color: RISK_COLORS[row.risk] },
    }));
    createChart("riskChart", {
        animation: false,
        tooltip: {
            position: point => [point[0] + 12, point[1] + 12],
            trigger: "item",
            formatter: item => `${item.name}: ${formatNumber(item.value)}`,
            textStyle: { fontFamily: FONT, fontSize: 12 },
        },
        series: [{
            type: "pie",
            radius: ["74%", "100%"],
            label: { show: false },
            data: pieData.length ? pieData : [{ name: "Нет данных", value: 1, itemStyle: { color: GRID_COLOR } }],
        }],
    });
}

export function renderPeriod(period) {
    document.querySelectorAll("[data-period]").forEach(button => {
        button.classList.toggle("is-active", button.dataset.period === period);
    });
}

export function renderLoading() {
    disposeCharts();
    periodMeta.textContent = "";
    content.innerHTML = '<p class="overview-message">Загрузка...</p>';
}

export function renderError(message) {
    disposeCharts();
    periodMeta.textContent = "";
    content.innerHTML = `<p class="overview-message overview-message--error">Ошибка: ${escapeHtml(message)}</p>`;
}

export function renderEmpty(range) {
    disposeCharts();
    periodMeta.textContent = formatRange(range.start, range.end);
    content.innerHTML = '<p class="overview-message">За период данных нет.</p>';
}

export function renderOverview(model, handlers) {
    disposeCharts();
    periodMeta.textContent = formatRange(model.range.start, model.range.end);
    content.innerHTML = `<div class="overview-grid">
        ${summaryPanel(model.summary, model.period)}
        ${activityPanel(model.metric, model.lastSeen)}
        ${riskPanel(model.riskLevels, model.distribution)}
        ${leadersPanel(model.leaders)}
        ${requestsPanel(model.requests)}
        ${detailPanel(model.detail)}
        ${originsPanel(model.observations)}
        ${geographyPanel(model.geography, model.geoPreset, model.geoRisk)}
        ${feedsPanel(model.feeds)}
        ${sourcesPanel(model.sources || [], model.range)}
    </div>`;
    renderCharts(model, handlers);
}

export function toggleRankRows(button) {
    const expanded = button.parentElement.classList.toggle("is-expanded");
    button.textContent = expanded ? "Свернуть" : button.dataset.label;
}

export function scrollToDetail() {
    document.getElementById("requestDetail")?.scrollIntoView({ block: "nearest" });
}

export function scrollToGeography() {
    document.getElementById("geography")?.scrollIntoView();
}
