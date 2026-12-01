import * as Auth from './auth.js';
import { createFeedList } from './feed_lists_api.js';

const REPUTATION_URL = `${Auth.API_BASE}/ch/reputation`;
const RECALC_URL = `${REPUTATION_URL}/recalc`;
const SETTINGS_URL = `${Auth.API_BASE}/api/settings`;

function errorText(detail, status) {
    if (Array.isArray(detail)) {
        return detail.map(item => item.msg || JSON.stringify(item)).join("; ");
    }
    return detail || `HTTP ${status}`;
}

function withCalc(body, calcId, preset) {
    if (calcId) return { ...body, calc_id: calcId };
    return preset ? { ...body, preset } : body;
}

async function requestJson(url, options = {}) {
    const response = await Auth.authFetch(url, options);
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(errorText(result.detail, response.status));
    }

    return result;
}

function postReputation(body, calcId, preset) {
    return Auth.authFetch(REPUTATION_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(withCalc(body, calcId, preset)),
    });
}

export function fetchCalcMeta(calcId) {
    return requestJson(
        `${REPUTATION_URL}/calcs/${encodeURIComponent(calcId)}`
    );
}

export async function fetchReputationPage({
    calcId,
    preset,
    filters,
    searchId,
    page,
    pageSize,
}) {
    let response;

    if (searchId) {
        response = await postReputation(
            { search_id: searchId, page, page_size: pageSize },
            calcId,
            preset
        );

        if (response.status === 410) {
            response = await postReputation(
                { ...filters, page, page_size: pageSize },
                calcId,
                preset
            );
        }
    } else {
        response = await postReputation(
            { ...filters, page, page_size: pageSize },
            calcId,
            preset
        );
    }

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(errorText(result.detail, response.status));
    }

    if (Array.isArray(result)) {
        return {
            data: result,
            total: result.length,
            page: 1,
            total_pages: 1,
        };
    }

    return result;
}

function postExport(body, calcId, preset) {
    return Auth.authFetch(`${REPUTATION_URL}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(withCalc(body, calcId, preset)),
    });
}

export async function exportReputation({
    calcId,
    preset,
    filters,
    searchId,
    onlyIp,
}) {
    let response;
    let effectiveSearchId = searchId;

    if (searchId) {
        response = await postExport(
            { search_id: searchId, only_ip: onlyIp },
            calcId,
            preset
        );

        if (response.status === 410) {
            effectiveSearchId = null;
            response = await postExport(
                { ...filters, only_ip: onlyIp },
                calcId,
                preset
            );
        }
    } else {
        response = await postExport(
            { ...filters, only_ip: onlyIp },
            calcId,
            preset
        );
    }

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(errorText(result.detail, response.status));
    }

    return {
        data: result.data || [],
        searchId: effectiveSearchId,
    };
}

export function saveReputationList({
    name,
    description,
    filters,
    calcId,
    preset,
}) {
    return createFeedList({
        name,
        description,
        source_type: "reputation",
        reputation_filters: withCalc(filters, calcId, preset),
    });
}

export async function fetchRecalcStatus() {
    const response = await Auth.authFetch(`${RECALC_URL}/status`);

    if (!response.ok) return null;

    const result = await response.json().catch(() => ({}));
    return result.running === true;
}

export function startRecalculation() {
    return requestJson(RECALC_URL, { method: "POST" });
}

export function fetchSettings() {
    return requestJson(SETTINGS_URL);
}

export async function saveMinScore(minScore) {
    const response = await Auth.authFetch(SETTINGS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            values: { "feed_lists.min_score": minScore },
        }),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            result.detail?.message
            || errorText(result.detail, response.status)
        );
    }

    return result;
}
