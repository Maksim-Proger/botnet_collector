import * as Auth from './auth.js';

const USERS_URL = `${Auth.API_BASE}/api/users`;
export class ApiError extends Error {}

async function request(path, options = {}) {
    const response = await Auth.authFetch(`${USERS_URL}${path}`, options);
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new ApiError(result.detail || `HTTP ${response.status}`);
    }

    return result;
}

export async function fetchUsers() {
    const response = await Auth.authFetch(`${USERS_URL}/`);

    if (!response.ok) {
        throw new Error("Ошибка загрузки");
    }

    return response.json();
}

export function changeUserPassword(username, newPassword) {
    return request('/change-password', {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            username,
            new_password: newPassword,
        }),
    });
}

export function deactivateUser(username) {
    return request('/delete', {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
    });
}

export function createUser(username, password) {
    return request('/create', {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
    });
}
