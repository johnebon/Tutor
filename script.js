'use strict';

const FORM_ENDPOINT = '/api/applications';

const form = document.querySelector('#application-form');
const formError = document.querySelector('#form-error');
const submitButton = document.querySelector('#submit-button');
const subjectSelect = document.querySelector('#subject');
const subjectButtons = Array.from(document.querySelectorAll('.subject'));

for (const button of subjectButtons) {
  button.addEventListener('click', () => {
    for (const item of subjectButtons) item.setAttribute('aria-pressed', String(item === button));
    document.querySelector('#hero-subject').textContent = button.dataset.title;
    subjectSelect.value = button.dataset.subject;
    if (subjectSelect.hasAttribute('aria-invalid')) validateField(subjectSelect);
  });
}

const validators = {
  parent: (field) => field.value.trim() ? '' : 'Укажите ваше имя.',
  contact: (field) => {
    const value = field.value.trim();
    if (!value) return 'Укажите телефон или имя в Telegram.';
    const phone = /^\+?[\d\s().-]+$/.test(value) && /^\d{10,15}$/.test(value.replace(/\D/g, ''));
    const telegram = /^(?:@|(?:https?:\/\/)?t\.me\/)[a-z0-9_]{5,32}\/?$/i.test(value);
    return phone || telegram ? '' : 'Введите телефон с кодом или Telegram в формате @username.';
  },
  grade: (field) => field.value ? '' : 'Выберите класс ребёнка.',
  subject: (field) => field.value ? '' : 'Выберите предмет.',
  goal: (field) => field.value ? '' : 'Выберите цель занятий.',
  consent: (field) => field.checked ? '' : 'Подтвердите согласие, чтобы отправить заявку.',
};

function validateField(field) {
  const message = validators[field.name](field);
  document.querySelector(`#${field.id}-error`).textContent = message;
  if (message) field.setAttribute('aria-invalid', 'true');
  else field.removeAttribute('aria-invalid');
  return !message;
}

for (const name of Object.keys(validators)) {
  const field = form.elements.namedItem(name);
  field.addEventListener(field.type === 'checkbox' || field.tagName === 'SELECT' ? 'change' : 'input', () => {
    if (field.hasAttribute('aria-invalid')) validateField(field);
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;
  formError.hidden = true;

  const invalidFields = Object.keys(validators).map((name) => form.elements.namedItem(name))
    .filter((field) => !validateField(field));
  if (invalidFields.length) {
    invalidFields[0].focus();
    return;
  }

  if (location.protocol === 'file:') {
    formError.textContent = 'В локальном файле форма не отправляется. Напишите нам в Telegram.';
    formError.hidden = false;
    return;
  }

  const body = new URLSearchParams();
  for (const [name, value] of new FormData(form)) body.set(name, value.trim());
  const buttonLabel = submitButton.firstChild;
  const originalLabel = buttonLabel.textContent;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  submitButton.disabled = true;
  buttonLabel.textContent = 'Отправляем… ';
  form.setAttribute('aria-busy', 'true');

  try {
    const response = await fetch(FORM_ENDPOINT, {
      method: 'POST', headers: { Accept: 'application/json' }, body, signal: controller.signal,
    });
    if (response.status === 503) {
      formError.textContent = 'Форма пока недоступна. Напишите нам в Telegram.';
      formError.hidden = false;
      return;
    }
    if (!response.ok || (await response.json())?.ok !== true) throw new Error('Application not confirmed');

    document.querySelector('#success-title').textContent = 'Спасибо! Мы свяжемся с вами в течение 30 минут.';
    form.reset();
    form.hidden = true;
    const success = document.querySelector('#success');
    success.hidden = false;
    success.focus();
  } catch {
    formError.textContent = 'Не удалось подтвердить отправку. Попробуйте ещё раз или напишите нам в Telegram.';
    formError.hidden = false;
  } finally {
    clearTimeout(timeout);
    submitButton.disabled = false;
    buttonLabel.textContent = originalLabel;
    form.removeAttribute('aria-busy');
  }
});

submitButton.disabled = false;