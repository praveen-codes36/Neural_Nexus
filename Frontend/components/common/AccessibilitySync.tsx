import { useEffect } from 'react';
import { useUiStore } from '../../store/useUiStore';

export function AccessibilitySync() {
  const language = useUiStore((s) => s.language);
  const highContrast = useUiStore((s) => s.highContrast);
  const fontSize = useUiStore((s) => s.fontSize);
  const reduceMotion = useUiStore((s) => s.reduceMotion);

  useEffect(() => {
    const html = document.documentElement;
    html.lang = language;

    html.classList.toggle('high-contrast', highContrast);
    html.classList.toggle('reduce-motion', reduceMotion);

    html.classList.remove('font-scale-sm', 'font-scale-md', 'font-scale-lg');
    html.classList.add(`font-scale-${fontSize}`);
  }, [language, highContrast, fontSize, reduceMotion]);

  return null;
}
