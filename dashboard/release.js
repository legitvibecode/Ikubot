/* IkuBot dashboard labels. */
(() => {
  document.title = 'IkuBot — Панель управления';

  const heading = document.querySelector('.release-copy strong');
  const subtitle = document.querySelector('.release-copy small');

  if (heading) heading.textContent = 'IkuBot';
  if (subtitle) subtitle.textContent = 'Бот работает. Паника отменяется.';

  document.querySelectorAll('.footer-version').forEach(el => {
    el.textContent = 'ХАОС ПОД КОНТРОЛЕМ';
  });

  document.querySelectorAll('.sidebar-version b').forEach(el => {
    el.textContent = 'IKUBOT';
  });
})();
