import { initOverviewActions } from './overview-actions.js';
import * as Auth from './auth.js';
import { initProfilePanel, requireAuthOrRedirect } from './app_shell.js';
import * as data from './overview-data.js';
import * as view from './overview-view.js';

const LOGIN_PAGE = '/templates/auth.html';
const content = document.getElementById("overviewContent");

const state = {
    period: "24h",
    metric: "events",
    distribution: "general",
    geoPreset: "general",
    geoRisk: "highplus",
    detail: null,
    overview: null,
    load: 0,
};

Auth.setSessionExpiredHandler(() => window.location.replace(LOGIN_PAGE));
requireAuthOrRedirect();

initProfilePanel({
    onLogout: async () => {
        await Auth.logout();
        window.location.replace(LOGIN_PAGE);
    },
});

initOverviewActions();

loadPeriod(state.period);

async function loadPeriod(period) {
    const load = ++state.load;
    state.period = period;
    state.detail = null;
    view.renderPeriod(period);
    view.renderLoading();
    try {
        const overview = await data.loadOverview(period);
        if (load !== state.load) return;
        state.overview = overview;
        render();
    } catch (e) {
        if (load !== state.load) return;
        view.renderError(e.message);
    }
}

function render() {
    const overview = state.overview;
    if (!data.hasBuckets(overview)) {
        view.renderEmpty(data.periodRange(overview));
        return;
    }
    view.renderOverview({
        period: state.period,
        metric: state.metric,
        distribution: state.distribution,
        geoPreset: state.geoPreset,
        geoRisk: state.geoRisk,
        range: data.periodRange(overview),
        lastSeen: overview.lastSeen,
        summary: data.summary(overview),
        activity: data.activity(overview, state.metric),
        riskLevels: data.riskLevels(overview, state.distribution),
        leaders: data.riskLeaders(overview),
        requests: data.requests(overview),
        detail: state.detail ? data.requestDetail(overview, state.detail.series, state.detail.index) : null,
        observations: overview.observations,
        geography: data.geography(overview, state.geoPreset, state.geoRisk),
        feeds: data.feeds(overview),
        sources: overview.sources,
    }, { onRequestPoint: openDetail });
}

function openDetail(series, index) {
    state.detail = { series, index };
    render();
    view.scrollToDetail();
}

document.querySelectorAll("[data-period]").forEach(button => {
    button.addEventListener("click", () => {
        if (button.dataset.period !== state.period) loadPeriod(button.dataset.period);
    });
});

content.addEventListener("click", (e) => {
    if (!state.overview) return;
    const metric = e.target.closest("[data-metric]");
    if (metric) {
        state.metric = metric.dataset.metric;
        render();
        return;
    }
    if (e.target.closest("[data-detail-close]")) {
        state.detail = null;
        render();
        return;
    }
    if (e.target.closest("[data-geo-all]")) {
        state.geoPreset = "general";
        state.geoRisk = "highplus";
        render();
        view.scrollToGeography();
        return;
    }
    const more = e.target.closest("[data-rank-more]");
    if (more) view.toggleRankRows(more);
});

content.addEventListener("change", (e) => {
    if (e.target.id === "distributionPreset") state.distribution = e.target.value;
    else if (e.target.id === "geoPreset") state.geoPreset = e.target.value;
    else if (e.target.id === "geoRisk") state.geoRisk = e.target.value;
    else return;
    render();
});
