/** Tiny element builder: h('button.primary', { onclick }, 'Go') */
export function h(tag, props = {}, ...children) {
  if (typeof props !== 'object' || props instanceof Node || Array.isArray(props)) { children.unshift(props); props = {}; }
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

/** A row of mutually exclusive options. */
export function choice(label, options, value, onChange) {
  const buttons = options.map(([id, text, disabled]) => h('button', {
    type: 'button', disabled: !!disabled, ariaPressed: String(id === value),
    onclick: () => { buttons.forEach((b, i) => { b.ariaPressed = String(options[i][0] === id); }); onChange(id); },
  }, text));
  return h('div.choice', { role: 'group', ariaLabel: label }, h('span.label', label), h('div.options', buttons));
}
