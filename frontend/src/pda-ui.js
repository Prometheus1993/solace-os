export const $ = (id) => document.getElementById(id);
export const text = (tag, value, className) => {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
};

export function show(screen) {
  for (const section of document.querySelectorAll('main > section')) {
    section.hidden = section.id !== screen;
  }
  $('home-title').hidden = screen !== 'home';
  $('home-link').hidden = screen === 'home';
  $(`${screen}-title`).focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

export function listButton(title, subtitle, aside, onClick) {
  const item = text('li', '');
  const button = text('button', '', 'list-button row');
  button.type = 'button';
  const label = text('span', '');
  label.append(text('strong', title));
  if (subtitle) label.append(text('small', subtitle));
  button.append(label, text('span', aside, 'meta marker list-action'));
  button.addEventListener('click', onClick);
  item.append(button);
  return item;
}
