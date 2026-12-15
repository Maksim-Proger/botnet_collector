import * as Auth from './auth.js';

const START_PAGE = '/templates/overview.html';

const form = document.querySelector('.login-form');
const error = document.getElementById('authError');
const submitButton = form.querySelector('button[type="submit"]');

if (Auth.isAuthenticated()) {
    window.location.replace(START_PAGE);
} else {
    document.querySelector('.login-page').classList.remove('is-hidden');
    form.addEventListener('submit', handleSubmit);
}

async function handleSubmit(event) {
    event.preventDefault();

    error.textContent = '';
    submitButton.disabled = true;

    const login = form.elements.login.value.trim();
    const password = form.elements.password.value;

    try {
        const success = await Auth.login(login, password);

        if (success) {
            window.location.replace(START_PAGE);
            return;
        }

        error.textContent = 'Неверный логин или пароль';
    } catch (err) {
        console.error(err);
        error.textContent = 'Сервер недоступен';
    } finally {
        submitButton.disabled = false;
    }
}
