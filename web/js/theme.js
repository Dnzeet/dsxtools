import { Storage } from './storage.js';

let colorMode = null;

export function darkMode() {
  document.documentElement.setAttribute('data-bs-theme', 'dark');
  if (colorMode && !colorMode.checked) {
    colorMode.checked = true;
  }
  Storage.preferredTheme.set('dark');
  switchSvgColors();
}

export function lightMode() {
  document.documentElement.setAttribute('data-bs-theme', 'light');
  if (colorMode && colorMode.checked) {
    colorMode.checked = false;
  }
  Storage.preferredTheme.set('light');
  switchSvgColors();
}

export function onToggleMode() {
  if (colorMode && !colorMode.checked) {
    lightMode();
  } else {
    darkMode();
  }
}

export function switchSvgColors() {
  const defaultColor = Storage.preferredTheme.get() === 'dark' ? '#2b3035' : '#ffffff';
  ['Controller_infills', 'Button_infills', 'L3_infill', 'R3_infill', 'Trackpad_infill', 'L1_infill', 'R1_infill'].forEach(id => {
    const group = document.getElementById(id);
    if (group) {
      const elements = group.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon');
      elements.forEach(el => {
        if (!el.style.transition) {
          el.style.transition = 'fill 0.10s, stroke 0.10s';
        }
        el.setAttribute('fill', defaultColor);
        el.setAttribute('stroke', defaultColor);
      });
    }
  });
}

export function getSystemDefaultTheme() {
  const darkThemeMq = window.matchMedia('(prefers-color-scheme: dark)');
  if (darkThemeMq.matches) {
    return 'dark';
  }
  return 'light';
}

export function bindThemeSwitch() {
  colorMode = document.getElementById('colorModeSwitch');
  if (!colorMode) return;

  var settings = Storage.preferredTheme.get();
  if (settings == null) {
    settings = getSystemDefaultTheme();
  }

  colorMode.checked = (settings === 'dark');
  colorMode.removeEventListener('change', onToggleMode);
  colorMode.addEventListener('change', onToggleMode);
}

export function setupTheme() {
  var settings = Storage.preferredTheme.get();
  if (settings == null) {
    settings = getSystemDefaultTheme();
  }
  document.documentElement.setAttribute('data-bs-theme', settings);
  bindThemeSwitch();
  switchSvgColors();
}

// Initial apply
setupTheme();
