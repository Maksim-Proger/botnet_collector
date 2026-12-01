import * as Auth from './auth.js';

const CALCS_URL = `${Auth.API_BASE}/ch/reputation/calcs`;

function errorText(detail, status) {
    if (Array.isArray(detail)) {
        return detail.map(item => item.msg || JSON.stringify(item)).join("; ");
    }
    return detail || `HTTP ${status}`;
}

async function requestJson(url, options = {}) {
    const response = await Auth.authFetch(url, options);
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(errorText(result.detail, response.status));
    }

    return result;
}

export function fetchCalcs(page, pageSize) {
    return requestJson(
        `${CALCS_URL}?page=${page}&page_size=${pageSize}`
    );
}

export function fetchCalcRows(calcId, page, pageSize) {
    return requestJson(
        `${CALCS_URL}/${calcId}/rows?page=${page}&page_size=${pageSize}`
    );
}

export function deleteCalc(calcId) {
    return requestJson(`${CALCS_URL}/${calcId}`, {
        method: "DELETE",
    });
}

export function createCalc(source, profile) {
    return requestJson(CALCS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile ? { source, profile } : { source }),
    });
}
