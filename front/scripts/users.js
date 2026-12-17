import * as Auth from './auth.js';
import { requireAuthOrRedirect, initProfilePanel } from './app_shell.js';
import {
    fetchUsers,
    changeUserPassword,
    deactivateUser as deactivateUserRequest,
    createUser,
    ApiError,
} from './users-data.js';
import * as View from './users-view.js';

const LOGIN_PAGE = '/templates/auth.html';

let changePwdUsername = "";

Auth.setSessionExpiredHandler(() => window.location.replace(LOGIN_PAGE));
requireAuthOrRedirect();

initProfilePanel({
    onLogout: async () => {
        await Auth.logout();
        window.location.replace(LOGIN_PAGE);
    },
});

async function loadUsers() {
    try {
        const users = await fetchUsers();
        View.renderUsers(users);
    } catch (error) {
        if (error.message === "Unauthorized") {
            window.location.replace(LOGIN_PAGE);
        } else {
            View.renderError(error);
        }
    }
}

window.openChangePassword = username => {
    changePwdUsername = username;
    View.openChangePassword(username);
};

document.getElementById("btnConfirmChangePassword").addEventListener(
    "click",
    async () => {
        const newPassword = View.getChangedPassword();

        if (!newPassword) {
            alert("Введите новый пароль");
            return;
        }

        if (newPassword.length < 4) {
            alert("Пароль должен содержать не менее 4 символов");
            return;
        }

        try {
            await changeUserPassword(changePwdUsername, newPassword);
            alert("Пароль изменён");
            View.closeChangePassword();
        } catch (error) {
            if (error.message === "Unauthorized") return;

            alert(error instanceof ApiError
                ? `Ошибка: ${error.message}`
                : "Ошибка при смене пароля"
            );
        }
    }
);

window.deactivateUser = async username => {
    if (!confirm(`Деактивировать пользователя "${username}"?`)) return;

    try {
        await deactivateUserRequest(username);
        await loadUsers();
    } catch (error) {
        if (error.message === "Unauthorized") return;

        alert(error instanceof ApiError
            ? `Ошибка: ${error.message}`
            : "Ошибка при деактивации"
        );
    }
};

document.getElementById("btnCreateUser").addEventListener(
    "click",
    async () => {
        const { username, password } = View.getNewUser();

        if (!username || !password) {
            alert("Заполните все поля");
            return;
        }

        if (password.length < 4) {
            alert("Пароль должен содержать не менее 4 символов");
            return;
        }

        try {
            await createUser(username, password);
            View.clearNewUserForm();
            await loadUsers();
        } catch (error) {
            if (error.message === "Unauthorized") return;

            alert(error instanceof ApiError
                ? `Ошибка: ${error.message}`
                : "Ошибка при создании пользователя"
            );
        }
    }
);

loadUsers();
