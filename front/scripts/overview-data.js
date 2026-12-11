import * as Auth from './auth.js';

export const RATING_PRESETS = ["general", "ru", "not_ru", "cis"];
export const RISK_LEVELS = ["critical", "high", "bad", "suspicious"];
export const REQUEST_SERIES = ["data", "feeds", "deliveries"];

const GEO_LIMIT = 12;
const FEEDS_LIMIT = 5;
const BUCKET_MS = { "24h": 60 * 60 * 1000, "7d": 24 * 60 * 60 * 1000 };

function errorText(detail, status) {
    if (Array.isArray(detail)) {
        return detail.map(item => item.msg || JSON.stringify(item)).join("; ");
    }
    if (detail && typeof detail === "object") {
        return detail.message || JSON.stringify(detail);
    }
    return detail || `HTTP ${status}`;
}

export async function loadOverview(period) {
    const params = new URLSearchParams({ period });
    const response = await Auth.authFetch(
        `${Auth.API_BASE}/api/overview?${params}`
    );
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(errorText(data.detail, response.status));
    }

    return {
        ...data,
        buckets: fillBuckets(data, BUCKET_MS[period]),
    };
}

export function riskCount(counts, risk) {
    if (!counts) return 0;
    if (risk === "highplus") return (counts.high || 0) + (counts.critical || 0);
    if (!risk) return Object.values(counts).reduce((sum, count) => sum + count, 0);
    return counts[risk] || 0;
}

function reputationSnapshots(overview) {
    const snapshots = Object.entries(overview.reputation).sort((a, b) => b[0].localeCompare(a[0]));
    return {
        time: snapshots[0]?.[0] || null,
        current: snapshots[0]?.[1] || {},
        previous: snapshots[1]?.[1] || {},
    };
}

function sumCounts(counts) {
    return Object.values(counts || {}).reduce((sum, count) => sum + count, 0);
}

function requestCount(bucket, series) {
    if (series === "deliveries") return sumCounts(bucket.deliveries?.counts);
    return bucket.requests[series];
}

export function hasBuckets(overview) {
    return Array.isArray(overview.buckets) && overview.buckets.length > 0;
}

function emptyBucket(time, step) {
    return {
        start: new Date(time).toISOString(),
        end: new Date(time + step).toISOString(),
        unique: 0,
        events: 0,
        requests: { data: 0, feeds: 0, lists: {} },
    };
}

function fillBuckets(data, step) {
    if (!hasBuckets(data)) return [];
    const byStart = new Map(data.buckets.map(bucket => [Date.parse(bucket.start), bucket]));
    const buckets = [];
    for (let time = Date.parse(data.from); time < Date.parse(data.to); time += step) {
        buckets.push(byStart.get(time) || emptyBucket(time, step));
    }
    return buckets;
}

export function periodRange(overview) {
    return { start: overview.from, end: overview.to };
}

export function summary(overview) {
    const reputation = reputationSnapshots(overview);
    const peak = hasBuckets(overview)
        ? overview.buckets.reduce((best, bucket) => bucket.events > best.events ? bucket : best)
        : null;
    return {
        events: overview.events,
        previousEvents: overview.previousEvents,
        unique: overview.unique,
        previousUnique: overview.previous,
        newIps: overview.observations?.newIps,
        peak,
        high: riskCount(reputation.current.general, "high"),
        critical: riskCount(reputation.current.general, "critical"),
        highPlus: riskCount(reputation.current.general, "highplus"),
        previousHighPlus: riskCount(reputation.previous.general, "highplus"),
        movement: overview.movement?.general || null,
    };
}

export function activity(overview, metric) {
    return overview.buckets.map(bucket => ({
        start: bucket.start,
        end: bucket.end,
        value: metric === "ip" ? bucket.unique : bucket.events,
    }));
}

export function riskLevels(overview, preset) {
    const reputation = reputationSnapshots(overview);
    const current = reputation.current[preset];
    const previous = reputation.previous[preset];
    return {
        time: reputation.time,
        total: riskCount(current),
        rows: RISK_LEVELS.map(risk => ({
            risk,
            count: riskCount(current, risk),
            previous: riskCount(previous, risk),
        })),
    };
}

function geoRanking(groups, risk) {
    return Object.entries(groups || {})
        .map(([id, row]) => ({ id, name: row.name || null, count: riskCount(row.risks, risk) }))
        .filter(row => row.count > 0)
        .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id, "en", { numeric: true }));
}

export function riskLeaders(overview) {
    const reputation = reputationSnapshots(overview);
    return {
        time: reputation.time,
        rows: RATING_PRESETS.map(preset => ({
            preset,
            total: riskCount(reputation.current[preset], "highplus"),
            country: geoRanking(overview.geo?.[preset]?.countries, "highplus")[0] || null,
            network: geoRanking(overview.geo?.[preset]?.networks, "highplus")[0] || null,
        })),
    };
}

export function geography(overview, preset, risk) {
    const countries = geoRanking(overview.geo?.[preset]?.countries, risk);
    const networks = geoRanking(overview.geo?.[preset]?.networks, risk);
    return {
        countries: countries.slice(0, GEO_LIMIT),
        networks: networks.slice(0, GEO_LIMIT),
        countryTotal: countries.length,
        networkTotal: networks.length,
    };
}

export function requests(overview) {
    return REQUEST_SERIES.map(series => {
        const values = overview.buckets.map(bucket => requestCount(bucket, series));
        return { series, values, total: values.reduce((sum, value) => sum + value, 0) };
    });
}

export function requestDetail(overview, series, index) {
    const bucket = overview.buckets[index];
    if (!bucket || !REQUEST_SERIES.includes(series)) return null;
    const counts = series === "deliveries" ? bucket.deliveries?.counts : bucket.requests.lists;
    const rows = series === "data" ? [] : Object.entries(counts || {})
        .sort((a, b) => b[1] - a[1])
        .map(([id, count]) => ({
            id,
            name: overview.lists.find(list => String(list.id) === id)?.name || null,
            count,
            items: series === "deliveries" ? bucket.deliveries.items?.[id] ?? null : null,
        }));
    return { series, index, start: bucket.start, end: bucket.end, total: requestCount(bucket, series), rows };
}

export function feeds(overview) {
    const requested = new Map();
    const delivered = new Map();
    overview.buckets.forEach(bucket => {
        Object.entries(bucket.requests.lists || {}).forEach(([id, count]) => {
            requested.set(id, (requested.get(id) || 0) + count);
        });
        Object.entries(bucket.deliveries?.counts || {}).forEach(([id, count]) => {
            delivered.set(id, (delivered.get(id) || 0) + count);
        });
    });
    return overview.lists
        .filter(list => requested.has(String(list.id)))
        .map(list => ({
            id: list.id,
            name: list.name,
            updatedAt: list.updated_at,
            requests: requested.get(String(list.id)),
            deliveries: delivered.get(String(list.id)) || 0,
            items: list.item_count,
            version: list.current_version,
        }))
        .sort((a, b) => b.requests - a.requests)
        .slice(0, FEEDS_LIMIT);
}
