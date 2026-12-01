const container = document.getElementById("users-list");
const changePasswordDialog = document.getElementById("changePasswordDialog");

function formatDate(value) {
    return value.split(".")[0].replace("T", " ");
}

export function renderUsers(users) {
    if (!users.length) {
        container.innerHTML = "<p>Нет пользователей</p>";
        return;
    }

    let html = `
        <table>
            <thead>
                <tr>
                    <th>ID</th>
                    <th>Логин</th>
                    <th>Статус</th>
                    <th>Дата создания</th>
                    <th>Действия</th>
                </tr>
            </thead>
            <tbody>
    `;

    users.forEach(user => {
        const badge = user.is_active
            ? `<span class="badge badge--active">Активен</span>`
            : `<span class="badge badge--inactive">Деактивирован</span>`;

        const actions = user.is_active
            ? `
                <button
                    class="btn btn--secondary btn--small"
                    onclick="window.openChangePassword('${user.username}')"
                >Пароль</button>
                <button
                    class="btn btn--danger btn--small"
                    onclick="window.deactivateUser('${user.username}')"
                >Деактивировать</button>
            `
            : "";

        html += `
            <tr>
                <td>${user.id}</td>
                <td>${user.username}</td>
                <td>${badge}</td>
                <td>${formatDate(user.created_at)}</td>
                <td>${actions}</td>
            </tr>
        `;
    });

    html += "</tbody></table>";
    container.innerHTML = html;
}

export function renderError(error) {
    container.innerHTML =
        `<p style="color:var(--color-danger)">Ошибка: ${error.message}</p>`;
}

export function openChangePassword(username) {
    document.getElementById("changePwdTarget").textContent =
        `Пользователь: ${username}`;
    document.getElementById("newPasswordChange").value = "";
    changePasswordDialog.showModal();
}

export function closeChangePassword() {
    changePasswordDialog.close();
}

export function getChangedPassword() {
    return document.getElementById("newPasswordChange").value;
}

export function getNewUser() {
    return {
        username: document.getElementById("newUsername").value.trim(),
        password: document.getElementById("newPassword").value,
    };
}

export function clearNewUserForm() {
    document.getElementById("newUsername").value = "";
    document.getElementById("newPassword").value = "";
}
