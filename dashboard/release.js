/* IkuBot dashboard labels. */
(() => {
  document.title = 'IkuBot — Панель управления';

  const heading = document.querySelector('.release-copy strong');
  const subtitle = document.querySelector('.release-copy small');

  if (heading) heading.textContent = 'IkuBot';
  if (subtitle) subtitle.textContent = 'Все настройки сервера — в одном месте. Даже те, которые лучше не трогать.';

  document.querySelectorAll('.footer-version').forEach(el => {
    el.textContent = 'СНАЧАЛА ПРОВЕРЬ, ПОТОМ ПАНИКУЙ';
  });

  document.querySelectorAll('.sidebar-version b').forEach(el => {
    el.textContent = 'IKUBOT';
  });
})();
