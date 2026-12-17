import * as Auth from './auth.js';
import { IP_REGEX } from './feed_lists_api.js';

const PAGE_SIZE = 100;
const EXPORT_MAX_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_TIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function pad(value) {
    return String(value).padStart(2, "0");
}

function formatDateTime(date) {
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} `
        + `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function withSeconds(time) {
    return time && time.length === 5 ? time + ":00" : time;
}

export function lastDayPeriod() {
    const now = new Date();
    return { from: formatDateTime(new Date(now.getTime() - DAY_MS)), to: formatDateTime(now) };
}

export function periodFromParams(params) {
    const from = params.get("from");
    const to = params.get("to");
    if (!DATE_TIME_RE.test(from || "") || !DATE_TIME_RE.test(to || "") || from > to) return null;
    return { from, to };
}

export function buildFilters(form) {
    const from = form.dateFrom ? `${form.dateFrom} ${withSeconds(form.timeFrom) || "00:00:00"}` : null;
    const to = form.dateTo ? `${form.dateTo} ${withSeconds(form.timeTo) || "23:59:59"}` : null;
    return {
        blocked_at: form.date || null,
        period: (from || to) ? { from, to } : null,
        ip: form.ip.trim() || null,
        source: form.source.trim() || null,
        profile: form.profile.trim() || null,
    };
}

export function isExportPeriodTooLong(dateFrom, dateTo) {
    if (!dateFrom || !dateTo) return false;
    return (new Date(dateTo) - new Date(dateFrom)) / DAY_MS > EXPORT_MAX_DAYS;
}

function postJson(path, body) {
    return Auth.authFetch(`${Auth.API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
}

export async function readEvents({ filters, searchId, page }) {
    let response;
    if (searchId) {
        response = await postJson("/ch/read", { search_id: searchId, page, page_size: PAGE_SIZE });
        if (response.status === 410) {
            response = await postJson("/ch/read", { ...filters, page, page_size: PAGE_SIZE });
        }
    } else {
        response = await postJson("/ch/read", { ...filters, page, page_size: PAGE_SIZE });
    }

    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || `HTTP ${response.status}`);
    const rows = result.data || [];
    if (!Array.isArray(rows)) throw new Error("Некорректный ответ сервера");

    return {
        rows,
        page: result.page || 1,
        total: result.total ?? null,
        totalPages: result.total_pages ?? null,
        searchId: result.search_id || null,
    };
}

export async function exportEvents(filters) {
    const response = await postJson("/ch/export", filters);
    if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || response.statusText);
    }
    const result = await response.json();
    return result.data || [];
}

export async function requestDG(payload) {
    const response = await postJson("/dg/request", payload);
    if (response.ok) return { ok: true };
    const err = await response.json();
    return { ok: false, detail: err.detail || response.statusText };
}

export async function sendRecords({ source, profile, records }) {
    const response = await postJson("/data/receive", { source, profile, records });
    return response.ok;
}

function buildXlsxRecords(buffer, now) {
    const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
    const worksheet = workbook.Sheets[workbook.SheetNames[0]];
    const rawData = XLSX.utils.sheet_to_json(worksheet);

    const records = [];
    let skipped = 0;

    rawData.forEach(row => {
        const lowerRow = Object.keys(row).reduce((acc, key) => {
            acc[key.toLowerCase()] = row[key];
            return acc;
        }, {});

        const ip = String(lowerRow.ip_address || "").trim();
        if (!IP_REGEX.test(ip)) {
            skipped++;
            return;
        }

        const record = {
            blocked_at: String(lowerRow.blocked_at || now).trim(),
            ip_address: ip
        };

        const profile = String(lowerRow.profile || "").trim();
        if (profile) record.profile = profile;

        records.push(record);
    });

    return { records, skipped };
}

function buildTxtRecords(buffer, now) {
    const text = new TextDecoder().decode(buffer);

    const records = [];
    let skipped = 0;

    text.split('\n').forEach(rawLine => {
        const line = rawLine.trim();
        if (!line) return;

        const comma = line.indexOf(",");
        const ip = (comma === -1 ? line : line.slice(0, comma)).trim();
        if (!IP_REGEX.test(ip)) {
            skipped++;
            return;
        }

        const record = {
            blocked_at: now,
            ip_address: ip
        };

        const profile = comma === -1 ? "" : line.slice(comma + 1).trim();
        if (profile) record.profile = profile;

        records.push(record);
    });

    return { records, skipped };
}

export async function parseRecordsFile(file) {
    const buffer = await file.arrayBuffer();
    const name = file.name.toLowerCase();
    const now = new Date().toISOString().replace('T', ' ').split('.')[0];
    if (name.endsWith('.xlsx')) return buildXlsxRecords(buffer, now);
    if (name.endsWith('.txt')) return buildTxtRecords(buffer, now);
    return { records: [], skipped: 0 };
}
