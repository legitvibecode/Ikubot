/* IkuBot developer announcement metadata. */
(() => {
  document.title = 'IkuBot — Полностью переписан';
  const heading = document.querySelector('.release-copy strong');
  const subtitle = document.querySelector('.release-copy small');
  if (heading) heading.textContent = 'IkuBot';
  if (subtitle) subtitle.textContent = 'Был полностью переписан. Это решение было принято разработчиком.';
  document.querySelectorAll('.footer-version').forEach(el => el.textContent = 'DEVELOPER DECISION');
  document.querySelectorAll('.sidebar-version b').forEach(el => el.textContent = 'RECODED');
})();